import { gzipSync, gunzipSync } from "node:zlib";
import { endpoint } from "../request.mjs";
import { active, bearerToken, digest, freshId, freshToken, json, matches, now } from "../sessionStorage.mjs";
import { isLiveView } from "./view.mjs";

const live = ["POST /live", "GET /live/{id}", "PUT /live/{id}", "DELETE /live/{id}"];
const guestLive = ["POST /guest/live", "PUT /guest/live/{id}", "DELETE /guest/live/{id}"];
export const liveRoutes = [...live, ...guestLive];

const lifetime = 2 * 60 * 60;
const maxBytes = 240 * 1024;
const invalid = () => json(400, { error: "Invalid presentation request" });
const tooLarge = () => json(413, { error: "Presentation too large" });
const missing = () => json(404, { error: "Presentation not found" });

function parse(event, method) {
  if (typeof event.body !== "string" || event.isBase64Encoded) return invalid();
  if (Buffer.byteLength(event.body) > maxBytes + 1024) return tooLarge();
  try {
    const input = JSON.parse(event.body);
    const { view, version } = input;
    if (Object.keys(input).length !== (method === "PUT" ? 2 : 1)) return invalid();
    if (method !== "POST" && (!Number.isSafeInteger(version) || version < 1)) return invalid();
    if (method === "DELETE") return { version };
    if (!isLiveView(view)) return invalid();
    const snapshot = JSON.stringify(view);
    if (Buffer.byteLength(snapshot) > maxBytes) return tooLarge();
    return { snapshot: { B: gzipSync(snapshot) }, version };
  } catch {
    return invalid();
  }
}

function metadata(item) {
  return { version: Number(item.version.N), expiresAt: Number(item.expiresAt.N) };
}

async function follow(event, db, row) {
  const token = bearerToken(event);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return missing();
  const { since } = event.queryStringParameters ?? {};
  if (since !== undefined && (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since)))) return invalid();
  // A strongly consistent read observes an end request as soon as it commits.
  const { Item } = await db.getItem({ ...row, ConsistentRead: true });
  if (!active(Item) || !matches(token, Item.viewerHash?.S)) return missing();
  const meta = metadata(Item);
  if (Number(since) === meta.version) return { statusCode: 204 };
  const view = JSON.parse(gunzipSync(Item.snapshot.B, { maxOutputLength: maxBytes }));
  return json(200, { ...meta, view });
}

async function present(event, db, row, { id, method, guest }) {
  // Only the route determines the credential type. An expired account token
  // must never create a guest presentation or take control of a guest room.
  const token = bearerToken(event);
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (guest) {
    if (method === "POST") {
      if (claims || Object.keys(event.headers).some(key => key.toLowerCase() === "authorization")) return invalid();
    } else if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return missing();
  } else if (!token || claims?.token_use !== "access" || typeof claims.sub !== "string" || !claims.sub.trim()) {
    return json(401, { error: "Sign in required" });
  }
  const input = parse(event, method);
  if (input.statusCode) return input;

  if (method === "POST") {
    const viewerToken = freshToken();
    const presenterToken = guest ? freshToken() : undefined;
    const expiresAt = now() + lifetime;
    await db.putItem({
      TableName: row.TableName, ConditionExpression: "attribute_not_exists(pk)",
      Item: {
        ...row.Key,
        // Keep transient rooms out of the sparse ByOwner session index.
        ...(guest ? { presenterHash: { S: digest(presenterToken) } } : { presenterSub: { S: claims.sub } }),
        viewerHash: { S: digest(viewerToken) },
        expiresAt: { N: String(expiresAt) },
        version: { N: "1" },
        snapshot: input.snapshot,
      },
    });
    return json(201, { id, viewerToken, presenterToken, version: 1, expiresAt });
  }

  // An update can replace only the snapshot and version. The fixed expiry,
  // owner and viewer link never change, and deleting wins over late writes.
  const owner = guest ? digest(token) : claims.sub;
  const field = guest ? "presenterHash" : "presenterSub";
  const other = guest ? "presenterSub" : "presenterHash";
  const condition = {
    ...row,
    ConditionExpression: `${field} = :owner AND attribute_not_exists(${other}) AND #v = :version AND expiresAt > :now`,
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":owner": { S: owner }, ":version": { N: String(input.version) }, ":now": { N: String(now()) },
    },
    ReturnValuesOnConditionCheckFailure: "ALL_OLD",
  };
  try {
    if (method === "DELETE") {
      await db.deleteItem(condition);
      return { statusCode: 204 };
    }
    const { Attributes } = await db.updateItem({
      ...condition,
      UpdateExpression: "SET #data = :snapshot, #v = :next",
      ExpressionAttributeNames: { ...condition.ExpressionAttributeNames, "#data": "snapshot" },
      ExpressionAttributeValues: {
        ...condition.ExpressionAttributeValues,
        ":snapshot": input.snapshot, ":next": { N: String(input.version + 1) },
      },
      ReturnValues: "ALL_NEW",
    });
    return json(200, metadata(Attributes));
  } catch (error) {
    if (error.name !== "ConditionalCheckFailedException") throw error;
    const item = error.Item;
    if (!active(item) || item[other] ||
        (guest ? !matches(token, item.presenterHash?.S) : item.presenterSub?.S !== owner)) return missing();
    return json(409, { error: "Presentation changed", version: Number(item.version.N) });
  }
}

export function liveEndpoint(db, { TABLE_NAME, ALLOWED_ORIGINS } = process.env) {
  function handle(event, guest) {
    const method = event.routeKey.split(" ")[0];
    const keys = Object.keys(event.queryStringParameters ?? {});
    if (keys.some(key => method !== "GET" || key !== "since")) return invalid();
    const id = method === "POST" ? freshId() : event.pathParameters?.id;
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return missing();
    const row = { TableName: TABLE_NAME, Key: { pk: { S: "live#" + id }, sk: { S: "room" } } };
    return method === "GET" ? follow(event, db, row) : present(event, db, row, { id, method, guest });
  }

  // Count starts separately so guest use cannot consume the signed-in quota.
  // Pans and viewer polling are subject to gateway throttling instead.
  const signed = endpoint("live", live, db, event => handle(event, false),
    { TABLE_NAME, ALLOWED_ORIGINS, DAILY_LIMIT: "1000", IP_DAILY_LIMIT: "20" }, { quotaMethods: ["POST"] });
  const guest = endpoint("live#guest", guestLive, db, event => handle(event, true),
    { TABLE_NAME, ALLOWED_ORIGINS, DAILY_LIMIT: "500", IP_DAILY_LIMIT: "10" }, { quotaMethods: ["POST"] });
  return event => guestLive.includes(event.routeKey) ? guest(event) : signed(event);
}
