import {
  active, bearerToken, conflict, digest, freshId, freshToken, json, matches, missing,
  now, parse, snapshotStore,
} from "../sessionStorage.mjs";

const GUEST_TTL_SECONDS = 90 * 86400;

function currentVersion(item) {
  return { version: Number(item.version.N), expiresAt: Number(item.expiresAt.N) };
}

export async function handleSession(event, storage) {
  const create = event.routeKey === "POST /sessions";
  const reading = event.routeKey === "GET /sessions/{id}";
  if (!create && !reading && event.routeKey !== "PUT /sessions/{id}") return missing();

  const id = create ? freshId() : event.pathParameters?.id;
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) return missing();
  const store = snapshotStore(storage, id, "sessions");
  let previous;
  if (!create) {
    const token = bearerToken(event);
    if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return missing();
    previous = await store.load();
    if (!active(previous) || !matches(token, previous.editHash?.S)) return missing();
    if (!store.validKey(previous.objectKey?.S)) return missing();
    if (reading) return store.read(previous, currentVersion(previous));
  }

  const input = parse(event, { create });
  if (input.statusCode) return input;
  if (previous && input.version !== currentVersion(previous).version) return conflict();

  // Check the edit token, version and expiry again atomically after staging
  // the new snapshot. Another collaborator could have saved in the meantime.
  const condition = () => ({
    ConditionExpression: "editHash = :edit AND #v = :version AND expiresAt > :now",
    ExpressionAttributeNames: { "#v": "version" },
    ExpressionAttributeValues: {
      ":edit": previous.editHash,
      ":version": previous.version,
      ":now": { N: String(now()) },
    },
  });

  const editToken = create ? freshToken() : null;
  const item = {
    editHash: previous?.editHash ?? { S: digest(editToken) },
    version: { N: String(create ? 1 : input.version + 1) },
    expiresAt: previous?.expiresAt ?? { N: String(now() + GUEST_TTL_SECONDS) },
  };
  if (!active(item)) return missing();
  const error = await store.save(input.payload, previous, item, condition);
  if (error) return error;
  const meta = currentVersion(item);
  return create ? json(201, { id, editToken, ...meta }) : json(200, meta);
}
