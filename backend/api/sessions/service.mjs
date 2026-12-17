import { isBrowserView } from "../view.mjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

const MAX_BYTES = 2 * 1024 * 1024;
const now = () => Math.floor(Date.now() / 1000);
const digest = (token) => createHash("sha256").update(token).digest("hex");
const freshToken = () => randomBytes(32).toString("base64url");
const freshId = () => randomBytes(16).toString("hex");
const excluded = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "bundleId",
  "ownerToken",
  "readToken",
]);

function json(statusCode, value) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  };
}

const missing = () => json(404, { error: "Session not found" });
const conflict = () => json(409, { error: "Session changed" });
const invalid = () => json(400, { error: "Invalid session request" });
const tooLarge = () => json(413, { error: "Session too large" });

// Allow browser view state, excluding local IDs, bundle capabilities, the
// custom track pool and any application bookkeeping attached to a session.
const fields = [
  "genomeId",
  "title",
  "tracks",
  "viewRegion",
  "userViewRegion",
  "highlights",
  "metadataTerms",
  "regionSets",
  "selectedRegionSet",
  "customGenome",
  "chromosomes",
  "width",
  "height",
];

function snapshot(session) {
  if (!isBrowserView(session)) return null;
  const view = {};
  for (const field of fields) {
    if (Object.hasOwn(session, field)) view[field] = session[field];
  }
  for (const track of view.tracks) delete track.id;
  return JSON.stringify(view);
}

function parse(event, create, deleting) {
  if (typeof event.body !== "string") return invalid();
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64") : Buffer.from(event.body);
  if (raw.length > MAX_BYTES) return tooLarge();
  try {
    const data = JSON.parse(raw, (key, value) => {
      return excluded.has(key) ? undefined : value;
    });
    if (!create && (!Number.isSafeInteger(data?.version) || data.version < 1)) return invalid();
    if (deleting) return { version: data.version };
    const payload = snapshot(data?.session);
    if (!payload) return invalid();
    if (Buffer.byteLength(payload) > MAX_BYTES) return tooLarge();
    return { version: data.version, payload };
  } catch {
    return invalid();
  }
}

function matches(hash, stored) {
  return (
    typeof stored === "string" &&
    /^[a-f0-9]{64}$/.test(stored) &&
    timingSafeEqual(Buffer.from(hash), Buffer.from(stored))
  );
}

async function removeObject(s3, object) {
  // The metadata pointer is already revoked. Lifecycle expiry is the fallback
  // if S3 cannot remove the unreferenced object immediately.
  try {
    await s3.deleteObject(object);
  } catch {
    // Do not retry an already committed mutation or log session identifiers.
  }
}

function currentVersion(item) {
  return { version: Number(item.version.N), expiresAt: Number(item.expiresAt.N) };
}

export async function handleSession(event, { db, s3, tableName, bucketName, ttlDays }) {
  const create = event.routeKey === "POST /sessions";
  const reading = event.routeKey === "GET /sessions/{id}";
  const deleting = event.routeKey === "DELETE /sessions/{id}";
  if (!create && !reading && !deleting && event.routeKey !== "PUT /sessions/{id}") return missing();

  const id = create ? freshId() : event.pathParameters?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) return missing();
  const row = { TableName: tableName, Key: { pk: { S: `session#${id}` }, sk: { S: "metadata" } } };
  const object = (Key) => ({ Bucket: bucketName, Key });
  const load = async () => {
    const { Item } = await db.getItem({ ...row, ConsistentRead: true });
    return Item;
  };
  const active = (item) => Number(item?.expiresAt?.N) > now();
  const prefix = `sessions/${id}/`;

  let previous;
  if (!create) {
    const auth = event.headers?.authorization ?? event.headers?.Authorization;
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(auth)?.[1];
    if (!token) return missing();
    previous = await load();
    if (!active(previous)) return missing();
    const hash = digest(token);
    const owner = matches(hash, previous.ownerHash?.S);
    const reader = matches(hash, previous.readHash?.S);
    if (!owner && !reader) return missing();
    if (!reading && !owner) return json(403, { error: "Read-only session" });
    const key = previous.objectKey?.S;
    if (!key?.startsWith(prefix) || !/^[0-9a-f]{32}\.json\.gz$/.test(key.slice(prefix.length)))
      return missing();

    if (reading) {
      try {
        const { Body } = await s3.getObject(object(key));
        const payload = gunzipSync(await Body.transformToByteArray(), {
          maxOutputLength: MAX_BYTES,
        });
        if (!active(previous)) return missing();
        return json(200, {
          access: owner ? "owner" : "viewer",
          session: JSON.parse(payload),
          ...currentVersion(previous),
        });
      } catch (error) {
        // A concurrent owner mutation may have removed the old snapshot.
        const latest = await load();
        if (!active(latest)) return missing();
        if (latest.objectKey.S !== key) return conflict();
        throw error;
      }
    }
  }

  const input = parse(event, create, deleting);
  if (input.statusCode) return input;
  if (previous && input.version !== currentVersion(previous).version) return conflict();

  // A strongly consistent read is insufficient by itself. Check the owner,
  // version and lease again as part of the atomic write or deletion.
  const condition = () => ({
    ConditionExpression: "ownerHash = :owner AND #v = :version AND expiresAt > :now",
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":owner": previous.ownerHash,
      ":version": previous.version,
      ":now": { N: String(now()) },
    },
  });
  if (deleting) {
    try {
      await db.deleteItem({ ...row, ...condition() });
    } catch (error) {
      if (error.name !== "ConditionalCheckFailedException") throw error;
      return active(await load()) ? conflict() : missing();
    }
    await removeObject(s3, object(previous.objectKey.S));
    return json(200, { deleted: true });
  }

  const tokens = create ? { ownerToken: freshToken(), readToken: freshToken() } : null;
  const key = `${prefix}${freshId()}.json.gz`;
  const item = {
    ...row.Key,
    ownerHash: previous?.ownerHash ?? { S: digest(tokens.ownerToken) },
    readHash: previous?.readHash ?? { S: digest(tokens.readToken) },
    version: { N: String(create ? 1 : input.version + 1) },
    expiresAt: previous?.expiresAt ?? { N: String(now() + ttlDays * 86400) },
    objectKey: { S: key },
  };
  if (!active(item)) return missing();

  // Each writer stages its own immutable object. A failed compare-and-swap
  // must never overwrite a winner's bytes or delete a committed snapshot.
  await s3.putObject({
    ...object(key),
    Body: gzipSync(input.payload),
    ContentType: "application/json",
    ContentEncoding: "gzip",
    IfNoneMatch: "*",
  });
  try {
    await db.putItem({
      TableName: tableName,
      Item: item,
      ...(create ? { ConditionExpression: "attribute_not_exists(pk)" } : condition()),
    });
  } catch (error) {
    // A timeout can hide a successful commit. Leave ambiguous objects to
    // lifecycle expiry. An SDK retry may also have hit our own prior write.
    if (error.name !== "ConditionalCheckFailedException") throw error;
    const latest = await load();
    if (latest?.objectKey?.S !== key) {
      await removeObject(s3, object(key));
      return active(latest) ? conflict() : missing();
    }
  }
  if (previous) await removeObject(s3, object(previous.objectKey.S));
  const meta = currentVersion(item);
  return create ? json(201, { id, ...tokens, ...meta }) : json(200, meta);
}
