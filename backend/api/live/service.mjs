import { endpoint } from "../request.mjs";
import { bearerToken, digest, freshId, freshToken, json, matches, now } from "../sessionStorage.mjs";
import { collaborate, initialRoster } from "./collaboration.mjs";
import {
  changed, decodeView, encodeView, idleTimeout, invalid, liveNow, maxBytes,
  metadata, missing, signIn, subject, tooLarge,
} from "./room.mjs";

const live = ["POST /live", "GET /live/{id}", "PUT /live/{id}", "DELETE /live/{id}"];
const guestLive = ["POST /guest/live", "PUT /guest/live/{id}", "DELETE /guest/live/{id}"];
const collaboration = "POST /live/{id}/collaboration";
export const liveRoutes = [...live, ...guestLive, collaboration];

const lifetime = 4 * 60 * 60;

function parse(event, method, guest) {
  if (typeof event.body !== "string" || event.isBase64Encoded) return invalid();
  if (Buffer.byteLength(event.body) > maxBytes + 1024) return tooLarge();
  try {
    const input = JSON.parse(event.body);
    const { view, version } = input;
    if (method !== "POST" && (!Number.isSafeInteger(version) || version < 1)) return invalid();
    const count = Object.keys(input).length;
    // A version-only PUT is a presenter check-in. An invalid view or extra
    // fields must not silently turn a failed snapshot into a check-in.
    if (method === "DELETE" || (method === "PUT" && count === 1)) return count === 1 ? { version } : invalid();
    if (method === "POST" && !guest && count === 2 && input.collaboration === true) {
      const data = encodeView(view);
      if (data.statusCode) return data;
      const roster = initialRoster(view);
      return roster ? { ...data, roster } : invalid();
    }
    if (count !== (method === "PUT" ? 2 : 1)) return invalid();
    return { ...encodeView(view), version };
  } catch {
    return invalid();
  }
}

async function follow(event, db, row) {
  const token = bearerToken(event);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return missing();
  const { since } = event.queryStringParameters ?? {};
  if (since !== undefined && (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since)))) return invalid();
  // A strongly consistent read observes an end request as soon as it commits.
  const { Item } = await db.getItem({ ...row, ConsistentRead: true });
  if (!liveNow(Item) || !matches(token, Item.viewerHash?.S)) return missing();
  const meta = metadata(Item);
  if (Number(since) === meta.version) return { statusCode: 204 };
  return json(200, { ...meta, view: decodeView(Item), ...(Item.roster && { collaboration: true }) });
}

async function present(event, db, row, { id, method, guest }) {
  // Only the route determines the credential type. An expired account token
  // must never create a guest presentation or take control of a guest room.
  const token = bearerToken(event);
  const sub = subject(event);
  if (guest) {
    if (method === "POST") {
      if (event.requestContext?.authorizer?.jwt?.claims || Object.keys(event.headers).some(key => key.toLowerCase() === "authorization")) return invalid();
    } else if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return missing();
  } else if (!sub) return signIn();
  const input = parse(event, method, guest);
  if (input.statusCode) return input;

  const time = now();
  if (method === "POST") {
    const viewerToken = freshToken();
    const presenterToken = guest ? freshToken() : undefined;
    const expiresAt = time + lifetime;
    await db.putItem({
      TableName: row.TableName, ConditionExpression: "attribute_not_exists(pk)",
      Item: {
        ...row.Key,
        ...input.roster,
        // Keep transient rooms out of the sparse ByOwner session index.
        ...(guest ? { presenterHash: { S: digest(presenterToken) } } : { presenterSub: { S: sub } }),
        viewerHash: { S: digest(viewerToken) },
        expiresAt: { N: String(expiresAt) },
        idleExpiresAt: { N: String(time + idleTimeout) },
        version: { N: "1" },
        snapshot: input.snapshot,
      },
    });
    return json(201, { id, viewerToken, presenterToken, version: 1, expiresAt });
  }

  // Check both deadlines atomically with the credentials and version. A
  // delayed check-in must never reactivate an expired or deleted room.
  const owner = guest ? digest(token) : sub;
  const field = guest ? "presenterHash" : "presenterSub";
  const other = guest ? "presenterSub" : "presenterHash";
  const request = {
    ...row,
    ConditionExpression: `${field} = :owner AND attribute_not_exists(${other}) AND #v = :version AND expiresAt > :now` +
      " AND (attribute_not_exists(idleExpiresAt) OR idleExpiresAt > :now)",
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":owner": { S: owner }, ":version": { N: String(input.version) }, ":now": { N: String(time) },
    },
    ReturnValuesOnConditionCheckFailure: "ALL_OLD",
  };
  try {
    if (method === "DELETE") {
      await db.deleteItem(request);
      return { statusCode: 204 };
    }
    request.UpdateExpression = "SET idleExpiresAt = :idle";
    request.ExpressionAttributeValues[":idle"] = { N: String(time + idleTimeout) };
    if (input.snapshot) {
      // In collaboration mode even the host must edit via operations. A
      // stale presenter snapshot could otherwise erase other people's work.
      request.ConditionExpression += " AND attribute_not_exists(#roster)";
      request.ExpressionAttributeNames["#roster"] = "roster";
      request.UpdateExpression += ", #data = :snapshot, #v = :next";
      request.ExpressionAttributeNames["#data"] = "snapshot";
      request.ExpressionAttributeValues[":snapshot"] = input.snapshot;
      request.ExpressionAttributeValues[":next"] = { N: String(input.version + 1) };
    }
    const { Attributes } = await db.updateItem({ ...request, ReturnValues: "ALL_NEW" });
    return json(200, metadata(Attributes));
  } catch (error) {
    if (error.name !== "ConditionalCheckFailedException") throw error;
    const item = error.Item;
    if (!liveNow(item) || item[other] ||
        (guest ? !matches(token, item.presenterHash?.S) : item.presenterSub?.S !== owner)) return missing();
    return item.roster && input.snapshot ? invalid() : changed(item);
  }
}

export function liveEndpoint(db, { TABLE_NAME, ALLOWED_ORIGINS } = process.env) {
  function handle(event, guest) {
    const method = event.routeKey.split(" ")[0];
    const keys = Object.keys(event.queryStringParameters ?? {});
    if (keys.some(key => method !== "GET" || key !== "since")) return invalid();
    const id = method === "POST" && event.routeKey !== collaboration ? freshId() : event.pathParameters?.id;
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return missing();
    const row = { TableName: TABLE_NAME, Key: { pk: { S: "live#" + id }, sk: { S: "room" } } };
    if (event.routeKey === collaboration) return collaborate(event, db, row);
    return method === "GET" ? follow(event, db, row) : present(event, db, row, { id, method, guest });
  }

  // Count starts separately so guest use cannot consume the signed-in quota.
  // Pans and viewer polling are subject to gateway throttling instead.
  const signed = endpoint("live", live, db, event => handle(event, false),
    { TABLE_NAME, ALLOWED_ORIGINS, DAILY_LIMIT: "1000", IP_DAILY_LIMIT: "20" }, { quotaMethods: ["POST"] });
  const guest = endpoint("live#guest", guestLive, db, event => handle(event, true),
    { TABLE_NAME, ALLOWED_ORIGINS, DAILY_LIMIT: "500", IP_DAILY_LIMIT: "10" }, { quotaMethods: ["POST"] });
  const edit = endpoint("live", [collaboration], db, handle,
    { TABLE_NAME, ALLOWED_ORIGINS }, { quotaMethods: [] });
  return event => event.routeKey === collaboration ? edit(event)
    : guestLive.includes(event.routeKey) ? guest(event) : signed(event);
}
