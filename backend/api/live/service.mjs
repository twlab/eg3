import { gzipSync, gunzipSync } from "node:zlib";
import { endpoint } from "../request.mjs";
import { active, bearerToken, digest, freshId, freshToken, json, matches, now } from "../sessionStorage.mjs";
import { isLiveView } from "./view.mjs";

const create = "POST /live";
const read = "GET /live/{id}";
const update = "PUT /live/{id}";
const end = "DELETE /live/{id}";
export const liveRoutes = [create, read, update, end];

const lifetime = 2 * 60 * 60;
const maxBytes = 240 * 1024;
const invalid = () => json(400, { error: "Invalid presentation request" });
const tooLarge = () => json(413, { error: "Presentation too large" });
const missing = () => json(404, { error: "Presentation not found" });

function parse(event) {
  if (typeof event.body !== "string" || event.isBase64Encoded) return invalid();
  if (Buffer.byteLength(event.body) > maxBytes + 1024) return tooLarge();
  try {
    const input = JSON.parse(event.body);
    const { view, version } = input;
    const creating = event.routeKey === create;
    if (Object.keys(input).length !== (event.routeKey === update ? 2 : 1)) return invalid();
    if (!creating && (!Number.isSafeInteger(version) || version < 1)) return invalid();
    if (event.routeKey === end) return { version };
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

async function present(event, db, row, id) {
  // API Gateway validates the issuer, client and scope on all write routes.
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const owner = claims?.sub;
  if (!bearerToken(event) || claims?.token_use !== "access" || typeof owner !== "string" || !owner.trim()) {
    return json(401, { error: "Sign in required" });
  }
  const input = parse(event);
  if (input.statusCode) return input;

  if (event.routeKey === create) {
    const viewerToken = freshToken();
    const expiresAt = now() + lifetime;
    await db.putItem({
      TableName: row.TableName, ConditionExpression: "attribute_not_exists(pk)",
      Item: {
        ...row.Key,
        // Keep transient rooms out of the sparse ByOwner session index.
        presenterSub: { S: owner },
        viewerHash: { S: digest(viewerToken) },
        expiresAt: { N: String(expiresAt) },
        version: { N: "1" },
        snapshot: input.snapshot,
      },
    });
    return json(201, { id, viewerToken, version: 1, expiresAt });
  }

  // An update can replace only the snapshot and version. The fixed expiry,
  // owner and viewer link never change, and deleting wins over late writes.
  const condition = {
    ...row,
    ConditionExpression: "presenterSub = :owner AND #v = :version AND expiresAt > :now",
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":owner": { S: owner }, ":version": { N: String(input.version) }, ":now": { N: String(now()) },
    },
    ReturnValuesOnConditionCheckFailure: "ALL_OLD",
  };
  try {
    if (event.routeKey === end) {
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
    if (!active(item) || item.presenterSub?.S !== owner) return missing();
    return json(409, { error: "Presentation changed", version: Number(item.version.N) });
  }
}

export function liveEndpoint(db, { TABLE_NAME, ALLOWED_ORIGINS } = process.env) {
  // Only starting rooms consumes the daily quota. Pans and polling happen
  // frequently and are subject to gateway throttling instead.
  return endpoint("live", liveRoutes, db, (event) => {
    const keys = Object.keys(event.queryStringParameters ?? {});
    if (keys.some(key => event.routeKey !== read || key !== "since")) return invalid();
    const id = event.routeKey === create ? freshId() : event.pathParameters?.id;
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return missing();
    const row = { TableName: TABLE_NAME, Key: { pk: { S: "live#" + id }, sk: { S: "room" } } };
    return event.routeKey === read ? follow(event, db, row) : present(event, db, row, id);
  }, { TABLE_NAME, ALLOWED_ORIGINS, DAILY_LIMIT: "1000", IP_DAILY_LIMIT: "20" }, { quotaMethods: ["POST"] });
}
