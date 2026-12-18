import { endpoint } from "../request.mjs";
import {
  active, bearerToken, conflict, digest, freshId, freshToken, invalid, json, matches,
  missing, now, parse, snapshotStore,
} from "../sessionStorage.mjs";

const OWNER_LIFETIME = 365 * 86400;
const idPattern = /^[0-9a-f]{32}$/;
const shareModes = ["view", "edit"];
export const accountRoutes = [
  "GET /me/sessions",
  "POST /me/sessions",
  "GET /me/sessions/{id}",
  "PUT /me/sessions/{id}",
  "DELETE /me/sessions/{id}",
  "PUT /me/sessions/{id}/sharing",
  "GET /shared/{id}",
  "PUT /shared/{id}",
];

// Return a fixed set of fields. Never expose account IDs, hashes or S3 keys
// in the list, link responses or session body.
function metadata(id, item) {
  return {
    id,
    title: item.title.S,
    genomeId: item.genomeId.S,
    version: Number(item.version.N),
    expiresAt: Number(item.expiresAt.N),
    access: item.access.S,
  };
}

async function list({ db, tableName }, owner) {
  const sessions = [];
  let cursor;
  do {
    const page = await db.query({
      TableName: tableName,
      IndexName: "ByOwner",
      KeyConditionExpression: "ownerSub = :owner",
      ExpressionAttributeValues: { ":owner": { S: owner } },
      ExclusiveStartKey: cursor,
    });
    for (const item of page.Items ?? []) {
      if (!active(item) || item.ownerSub?.S !== owner || item.sk?.S !== "metadata") continue;
      const match = /^owned#([0-9a-f]{32})$/.exec(item.pk?.S);
      if (match) sessions.push(metadata(match[1], item));
    }
    cursor = page.LastEvaluatedKey;
  } while (cursor);
  sessions.sort((a, b) => b.expiresAt - a.expiresAt);
  return json(200, { sessions });
}

// Sharing changes, edits and deletion compete for the same version. Check
// the caller's authority again in the write, after any S3 upload.
function writeCondition(previous, shared) {
  const condition = {
    ConditionExpression: "ownerSub = :owner AND #v = :version AND expiresAt > :now",
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":owner": previous.ownerSub,
      ":version": previous.version,
      ":now": { N: String(now()) },
    },
  };
  if (shared) {
    condition.ConditionExpression += " AND shareHash = :hash AND #access = :edit";
    condition.ExpressionAttributeNames["#access"] = "access";
    condition.ExpressionAttributeValues[":hash"] = previous.shareHash;
    condition.ExpressionAttributeValues[":edit"] = { S: "edit" };
  }
  return condition;
}

async function manage({ db, tableName }, store, id, previous, input, deleting) {
  const condition = writeCondition(previous, false);
  try {
    if (deleting) {
      // Revoke access first, so a deferred object cleanup never restores it.
      await db.deleteItem({ ...store.row, ...condition });
      await store.remove(previous.objectKey.S);
      return json(200, { deleted: true });
    }
    const { access, version } = input;
    if (access !== "private" && !shareModes.includes(access)) return invalid();
    const next = {
      ...previous,
      access: { S: access },
      version: { N: String(version + 1) },
    };
    // Reissuing a link also rotates its secret. The raw token exists only
    // in this response and cannot be recovered from storage later.
    const shareToken = access === "private" ? undefined : freshToken();
    if (shareToken) next.shareHash = { S: digest(shareToken) };
    else delete next.shareHash;
    await db.putItem({ TableName: tableName, Item: next, ...condition });
    return json(200, { ...metadata(id, next), shareToken });
  } catch (error) {
    if (error.name !== "ConditionalCheckFailedException") throw error;
    return active(await store.load()) ? conflict() : missing();
  }
}

export function accountEndpoint(storage, config = process.env) {
  const handle = (event, limit) => handleAccount(event, storage, limit);
  return endpoint("accounts", accountRoutes, storage.db, handle, config, { onQuotaExceeded: handle });
}

export async function handleAccount(event, storage, limit) {
  const route = event.routeKey;
  if (!accountRoutes.includes(route)) return missing();
  // A full daily quota must never strand a public link. Only revocation
  // can proceed, through the same JWT, owner and conditional version checks.
  const sharing = route === "PUT /me/sessions/{id}/sharing";
  if (limit && !sharing) return limit;
  const revoke = limit && parse(event, { metadataOnly: true });
  if (limit && revoke.access !== "private") return limit;

  const shared = route.includes(" /shared/");
  const token = bearerToken(event);
  // Only trust the claims API Gateway supplies after validating the user
  // pool, app client and scope. Shared routes never inherit owner access.
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const owner = claims?.sub;
  if (shared) {
    if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return missing();
  } else if (!token || claims?.token_use !== "access" ||
             typeof owner !== "string" || !owner.trim()) {
    return json(401, { error: "Sign in required" });
  }
  if (route === "GET /me/sessions") return list(storage, owner);

  const create = route === "POST /me/sessions";
  const deleting = route === "DELETE /me/sessions/{id}";
  const id = create ? freshId() : event.pathParameters?.id;
  if (typeof id !== "string" || !idPattern.test(id)) return missing();
  const store = snapshotStore(storage, id, "owned");

  const canRead = (item) => active(item) && (
    shared
      ? shareModes.includes(item.access?.S) && matches(token, item.shareHash?.S)
      : item.ownerSub?.S === owner
  );
  let previous;
  if (!create) {
    previous = await store.load();
    if (!canRead(previous) || !store.validKey(previous.objectKey?.S)) return missing();
    if (route.startsWith("GET ")) {
      return store.read(previous, metadata(id, previous), shared ? canRead : undefined);
    }
    if (shared && previous.access.S !== "edit") {
      return json(403, { error: "This link allows viewing only" });
    }
  }

  const input = revoke || parse(event, { create, metadataOnly: sharing || deleting });
  if (input.statusCode) return input;
  if (previous && Number(previous.version.N) !== input.version) return conflict();
  // Do not turn repeated "private" requests into unmetered version bumps.
  if (limit && (!shareModes.includes(previous.access?.S) || !previous.shareHash?.S)) return limit;
  if (sharing || deleting) return manage(storage, store, id, previous, input, deleting);

  // These labels also appear in the ownership index. The actual view stays
  // in S3, so even large views do not consume the DynamoDB item size limit.
  if (Buffer.byteLength(input.title) > 1024 || Buffer.byteLength(input.genomeId) > 1024)
    return invalid();
  const item = {
    ...previous,
    ownerSub: previous?.ownerSub ?? { S: owner },
    access: previous?.access ?? { S: "private" },
    title: { S: input.title },
    genomeId: { S: input.genomeId },
    version: { N: String(create ? 1 : input.version + 1) },
    expiresAt: shared ? previous.expiresAt : { N: String(now() + OWNER_LIFETIME) },
  };
  const error = await store.save(input.payload, previous, item, () => writeCondition(previous, shared));
  return error ?? json(create ? 201 : 200, metadata(id, item));
}
