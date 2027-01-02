import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { isBrowserView, isPrivateField } from "./view.mjs";

const MAX_BYTES = 2 * 1024 * 1024;
const excluded = new Set(["__proto__", "constructor", "prototype"]);
export const now = () => Math.floor(Date.now() / 1000);
export const active = (item) => Number(item?.expiresAt?.N) > now();
export const digest = (token) => createHash("sha256").update(token).digest("hex");
export const freshToken = () => randomBytes(32).toString("base64url");
export const freshId = () => randomBytes(16).toString("hex");

export function bearerToken(event) {
  const auth = event.headers?.authorization ?? event.headers?.Authorization;
  return typeof auth === "string" ? /^Bearer ([^\s,]+)$/i.exec(auth)?.[1] : undefined;
}

export function matches(token, stored) {
  return (
    typeof token === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(token) &&
    typeof stored === "string" &&
    /^[a-f0-9]{64}$/.test(stored) &&
    timingSafeEqual(Buffer.from(digest(token)), Buffer.from(stored))
  );
}

export function json(statusCode, value) {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  };
}

export const missing = () => json(404, { error: "Session not found" });
export const conflict = () => json(409, { error: "Session changed" });
export const invalid = () => json(400, { error: "Invalid session request" });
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
  "pangenome",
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

export function parse(event, { create = false, metadataOnly = false } = {}) {
  if (typeof event.body !== "string") return invalid();
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64") : Buffer.from(event.body);
  if (raw.length > MAX_BYTES) return tooLarge();
  try {
    const data = JSON.parse(raw, (key, value) => {
      return excluded.has(key) || isPrivateField(key, value) ? undefined : value;
    });
    if (!create && (!Number.isSafeInteger(data?.version) || data.version < 1)) return invalid();
    if (metadataOnly) return { version: data.version, access: data.access };
    const payload = snapshot(data?.session);
    if (!payload) return invalid();
    if (Buffer.byteLength(payload) > MAX_BYTES) return tooLarge();
    const { title, genomeId } = data.session;
    return { version: data.version, payload, title: title ?? "", genomeId };
  } catch {
    return invalid();
  }
}

export function snapshotStore({ db, s3, tableName, bucketName }, id, collection) {
  const partition = collection === "owned" ? "owned" : "session";
  const row = { TableName: tableName, Key: { pk: { S: `${partition}#${id}` }, sk: { S: "metadata" } } };
  const prefix = `${collection}/${id}/`;
  const object = (Key) => ({ Bucket: bucketName, Key });
  const validKey = (key) =>
    key?.startsWith(prefix) && /^[0-9a-f]{32}\.json\.gz$/.test(key.slice(prefix.length));

  async function load() {
    const { Item } = await db.getItem({ ...row, ConsistentRead: true });
    return Item;
  }

  async function remove(key) {
    // Lifecycle expiry is the fallback if S3 cannot remove an unreferenced object.
    try {
      await s3.deleteObject(object(key));
    } catch {
      // Do not retry an already committed mutation or log session identifiers.
    }
  }

  async function read(item, meta, recheck) {
    const key = item.objectKey.S;
    let session;
    try {
      const { Body } = await s3.getObject(object(key));
      const payload = gunzipSync(await Body.transformToByteArray(), { maxOutputLength: MAX_BYTES });
      session = JSON.parse(payload);
    } catch (error) {
      // A concurrent update may have removed the old snapshot.
      const latest = await load();
      if (!active(latest) || (recheck && !recheck(latest))) return missing();
      if (latest.objectKey.S !== key) return conflict();
      throw error;
    }
    // An owner can revoke sharing even while a collaborator is loading the snapshot.
    if (!active(item) || (recheck && !recheck(await load()))) return missing();
    return json(200, { session, ...meta });
  }

  async function save(payload, previous, item, condition) {
    // Stage each update independently. A failed conditional write must never
    // overwrite a winner's bytes or delete a committed snapshot.
    const key = `${prefix}${freshId()}.json.gz`;
    await s3.putObject({
      ...object(key),
      Body: gzipSync(payload),
      ContentType: "application/json",
      ContentEncoding: "gzip",
      IfNoneMatch: "*",
    });
    try {
      await db.putItem({
        TableName: tableName,
        Item: { ...row.Key, ...item, objectKey: { S: key } },
        ...(previous ? condition() : { ConditionExpression: "attribute_not_exists(pk)" }),
      });
    } catch (error) {
      // A timeout can hide a successful commit. Leave ambiguous objects to
      // lifecycle expiry. An SDK retry may also have hit our own prior write.
      if (error.name !== "ConditionalCheckFailedException") throw error;
      const latest = await load();
      if (latest?.objectKey?.S !== key) {
        await remove(key);
        return active(latest) ? conflict() : missing();
      }
    }
    if (previous) await remove(previous.objectKey.S);
  }

  return { row, load, validKey, read, save, remove };
}
