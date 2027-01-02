import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { accountEndpoint, accountRoutes } from "../api/accounts/service.mjs";
import { handleShortLink } from "../api/short-links/service.mjs";

const session = {
  genomeId: "hg38",
  title: "Signal 🧬",
  tracks: [{ type: "bigwig", flip: true }],
  viewRegion: "chr1:1-500",
};
const origin = "https://mirror.example.org";
const alice = { sub: "user-a", token_use: "access", email: "private@example.org" };
const bob = { sub: "user-b", token_use: "access" };
const year = 365 * 86400;

function reject() {
  throw Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
}

// Model compare-and-swap and one-row pages. Return copies as the SDK does,
// including a fresh row on each consistent read.
function fixture({ ip = 50, total = 1000 } = {}) {
  const counts = new Map();
  const rows = new Map();
  const objects = new Map();
  function check(input, key) {
    const previous = rows.get(key);
    const values = input.ExpressionAttributeValues;
    if (!values) {
      assert.equal(input.ConditionExpression, "attribute_not_exists(pk)");
      if (previous) reject();
      return;
    }
    assert.match(input.ConditionExpression, /ownerSub = :owner AND #v = :version AND expiresAt > :now/);
    assert.equal(input.ExpressionAttributeNames["#v"], "version");
    if (!previous || previous.ownerSub.S !== values[":owner"].S ||
        previous.version.N !== values[":version"].N ||
        Number(previous.expiresAt.N) <= Number(values[":now"].N)) reject();
    if (values[":hash"]) {
      assert.match(input.ConditionExpression, /shareHash = :hash AND #access = :edit/);
      assert.equal(input.ExpressionAttributeNames["#access"], "access");
      assert.equal(values[":edit"].S, "edit");
      if (previous.shareHash?.S !== values[":hash"].S || previous.access.S !== "edit") reject();
    }
  }
  const db = {
    async getItem({ Key, ConsistentRead }) {
      assert.equal(ConsistentRead, true);
      assert.equal(Key.sk.S, "metadata");
      return { Item: structuredClone(rows.get(Key.pk.S)) };
    },
    async putItem(input) {
      const row = input.Item;
      assert.match(row.pk.S, /^owned#[a-f0-9]{32}$/);
      assert.equal(row.sk.S, "metadata");
      check(input, row.pk.S);
      rows.set(row.pk.S, structuredClone(row));
    },
    async deleteItem(input) {
      check(input, input.Key.pk.S);
      rows.delete(input.Key.pk.S);
    },
    async query(input) {
      assert.equal(input.IndexName, "ByOwner");
      assert.equal(input.KeyConditionExpression, "ownerSub = :owner");
      const filtered = [...rows.values()].filter(
        (row) => row.ownerSub.S === input.ExpressionAttributeValues[":owner"].S,
      );
      const i = input.ExclusiveStartKey
        ? 1 + filtered.findIndex((row) => row.pk.S === input.ExclusiveStartKey.pk.S)
        : 0;
      return {
        Items: filtered.slice(i, i + 1),
        LastEvaluatedKey: i + 1 < filtered.length ? { pk: filtered[i].pk } : undefined,
      };
    },
    async updateItem(input) {
      assert.match(input.Key.pk.S, /^quota#accounts#/);
      const key = JSON.stringify(input.Key);
      const count = counts.get(key) ?? 0;
      if (count >= Number(input.ExpressionAttributeValues[":limit"].N)) reject();
      counts.set(key, count + 1);
    },
  };
  const s3 = {
    async putObject({ Key, Body, ContentEncoding, IfNoneMatch }) {
      assert.match(Key, /^owned\/[0-9a-f]{32}\/[0-9a-f]{32}\.json\.gz$/);
      assert.equal(IfNoneMatch, "*");
      assert.equal(ContentEncoding, "gzip");
      assert.equal(objects.has(Key), false);
      objects.set(Key, Body);
    },
    async getObject({ Key }) {
      if (!objects.has(Key)) throw new Error("Gone");
      return { Body: { transformToByteArray: async () => objects.get(Key) } };
    },
    async deleteObject({ Key }) {
      objects.delete(Key);
    },
  };
  const handler = accountEndpoint(
    { db, s3, tableName: "table", bucketName: "bucket" },
    { TABLE_NAME: "table", ALLOWED_ORIGINS: origin, IP_DAILY_LIMIT: String(ip), DAILY_LIMIT: String(total) },
  );
  async function request(routeKey, { id, data, claims = alice, token = "dummy-access", ...overrides } = {}) {
    const response = await handler({
      routeKey,
      pathParameters: { id },
      headers: { origin, "content-type": "application/json", authorization: token && "Bearer " + token },
      body: JSON.stringify(data),
      requestContext: { authorizer: { jwt: { claims } }, http: { sourceIp: "192.0.2.1" } },
      ...overrides,
    });
    assert.equal(response.headers["cache-control"], "no-store");
    return { code: response.statusCode, ...JSON.parse(response.body) };
  }
  const create = (view = session, claims) => request("POST /me/sessions", { data: { session: view }, claims });
  const share = (id, version, access) =>
    request("PUT /me/sessions/{id}/sharing", { id, data: { version, access } });
  const row = (id) => rows.get("owned#" + id);
  return { request, create, share, row, db, s3, rows, objects };
}

test("an account session shares the saved graph controls alongside ordinary tracks", async () => {
  const f = fixture();
  const view = { ...session, pangenome: {
    graph: "example-1", assembly: "hg38", position: session.viewRegion,
    lanes: ["HG00621#1"], mode: "sequence", site: 32, layers: [],
  } };
  const { id } = await f.create(view);
  assert.deepEqual((await f.request("GET /me/sessions/{id}", { id })).session, view);
  const { shareToken } = await f.share(id, 1, "view");
  const shared = await f.request("GET /shared/{id}", { id, token: shareToken, claims: null });
  assert.deepEqual(shared.session, view);
});

test("only authenticated access tokens may enter owner routes", async () => {
  const f = fixture();
  for (const route of accountRoutes.filter((r) => r.includes(" /me/"))) {
    for (const bad of [{ token: null }, { claims: null }, { claims: { sub: "" } },
      { claims: { ...alice, token_use: "id" } }, { claims: { token_use: "access" } }]) {
      assert.equal((await f.request(route, { ...bad, data: { session, ownerSub: alice.sub } })).code, 401);
    }
  }
  assert.equal((await f.request("GET /me/sessions", { headers: { origin: "https://other.example" } })).code, 403);
  assert.equal(f.rows.size + f.objects.size, 0);
});

test("private snapshots have a 365-day lifetime, scrub credentials and list only the owner’s active metadata", async (t) => {
  let time = Date.UTC(2026, 11, 17);
  t.mock.method(Date, "now", () => time);
  const f = fixture();
  const { id: expired } = await f.create();
  f.row(expired).expiresAt.N = String(time / 1000);
  const first = await f.create({
    ...session, ownerSub: bob.sub, access: "edit",
    tracks: [{ ...session.tracks[0], id: "local", authorization: "sensitive", shareToken: "secret",
      accessToken: "token", refresh_token: "private", ownerSub: alice.sub }],
  });
  const { id, code, ...meta } = first;
  assert.equal(code, 201);
  assert.deepEqual(meta, {
    title: session.title, genomeId: "hg38", version: 1, access: "private", expiresAt: time / 1000 + year,
  });
  assert.equal(f.row(id).ownerSub.S, alice.sub);
  assert.equal(f.row(id).shareHash, undefined);
  assert(!JSON.stringify(f.row(id)).includes(alice.email));
  assert.deepEqual(JSON.parse(gunzipSync(f.objects.get(f.row(id).objectKey.S))), session);
  const loaded = await f.request("GET /me/sessions/{id}", { id });
  assert.deepEqual(loaded, { code: 200, id, ...meta, session });
  await f.create(session, bob);
  time += 1000;
  const { id: second } = await f.create();
  assert.deepEqual(await f.request("GET /me/sessions"), { code: 200, sessions: [
    { id: second, ...meta, expiresAt: meta.expiresAt + 1 }, { id, ...meta },
  ] });
  time = meta.expiresAt * 1000;
  assert.equal((await f.request("GET /me/sessions/{id}", { id })).code, 404);
  assert.equal((await f.request("GET /me/sessions")).sessions.length, 1);
});

test("owner data, sharing and deletion stay inaccessible to another account even with a valid link", async () => {
  const f = fixture();
  const { id } = await f.create();
  const link = await f.share(id, 1, "edit");
  for (const route of accountRoutes.filter((r) => r.includes(" /me/sessions/{id}"))) {
    const response = await f.request(route, {
      id, token: link.shareToken, claims: bob, data: { version: 2, access: "private", session },
    });
    assert.deepEqual(response, { code: 404, error: "Session not found" });
  }
  assert.equal((await f.request("GET /shared/{id}", { id, token: null })).code, 404);
  const other = await f.create();
  assert.equal((await f.request("GET /shared/{id}", { id: other.id, token: link.shareToken })).code, 404);
  assert.equal((await f.request("DELETE /shared/{id}", { id, token: link.shareToken })).code, 404);
  assert.equal(f.row(id).version.N, "2");
  assert.equal(f.objects.size, 2);
});

test("share links rotate, downgrade and revoke without exposing owner identity or changing expiry", async (t) => {
  let time = Date.UTC(2026, 11, 17);
  t.mock.method(Date, "now", () => time);
  const f = fixture();
  const { id, expiresAt } = await f.create();
  const read = (token) => f.request("GET /shared/{id}", { id, token, claims: null });
  time += 86400 * 1000;
  const { shareToken, code, ...meta } = await f.share(id, 1, "view");
  assert.equal(code, 200);
  assert.equal(meta.expiresAt, expiresAt);
  assert.match(shareToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(f.row(id).shareHash.S, /^[a-f0-9]{64}$/);
  assert(!JSON.stringify(f.row(id)).includes(shareToken));
  assert.deepEqual(await read(shareToken), {
    code: 200, id, title: session.title, genomeId: "hg38", version: 2,
    access: "view", expiresAt, session,
  });
  assert.equal((await f.request("PUT /shared/{id}", {
    id, token: shareToken, data: { session, version: 2 },
  })).code, 403);
  const rotated = await f.share(id, 2, "view");
  assert.notEqual(rotated.shareToken, shareToken);
  assert.equal((await read(shareToken)).code, 404);
  assert.equal((await read(rotated.shareToken)).code, 200);
  const revoke = await f.share(id, 3, "private");
  assert.equal(revoke.version, 4);
  assert.equal(revoke.shareToken, undefined);
  assert.equal(f.row(id).shareHash, undefined);
  assert.equal((await read(rotated.shareToken)).code, 404);
  assert.equal(f.objects.size, 1);
});

for (const [access, limits] of [["view", { ip: 2 }], ["edit", { total: 2 }]]) {
  test(`a full ${Object.keys(limits)[0]} quota still lets only the owner revoke an existing ${access} link`, async () => {
    const f = fixture(limits);
    const { id, expiresAt } = await f.create();
    const { shareToken, version } = await f.share(id, 1, access);
    assert.equal(version, 2);
    const original = structuredClone(f.row(id));
    const read = () => f.request("GET /shared/{id}", { id, token: shareToken, claims: null });
    const data = { version, access: "private" };
    const revoke = (options) => f.request("PUT /me/sessions/{id}/sharing", { id, data, ...options });
    assert.equal((await f.create()).code, 429);
    assert.equal((await f.share(id, version, "edit")).code, 429);
    assert.equal((await f.share(id, version, "view")).code, 429);
    assert.equal((await f.request("PUT /me/sessions/{id}", { id, data: { ...data, session } })).code, 429);
    assert.equal((await f.request("PUT /shared/{id}", { id, token: shareToken, data: { ...data, session } })).code, 429);
    assert.equal((await revoke({ token: null })).code, 401);
    assert.equal((await revoke({ claims: bob })).code, 404);
    assert.equal((await revoke({ claims: { ...alice, token_use: "id" } })).code, 401);
    assert.equal((await revoke({ requestContext: { authorizer: { jwt: { claims: alice } } } })).code, 429);
    assert.equal((await f.share(id, 1, "private")).code, 409);
    assert.equal((await read()).code, 200);
    assert.deepEqual(f.row(id), original);

    const result = await revoke();
    assert.equal(result.code, 200);
    assert.equal(result.version, 3);
    assert.equal(result.expiresAt, expiresAt);
    assert.equal(result.access, "private");
    assert.equal(f.row(id).shareHash, undefined);
    assert.equal((await read()).code, 404);
    assert.equal((await f.share(id, 3, "private")).code, 429);
    assert.equal((await f.share(id, 3, "view")).code, 429);
    assert.equal(f.row(id).version.N, "3");
    assert.equal(f.row(id).objectKey.S, original.objectKey.S);
    assert.equal(f.objects.size, 1);
  });
}

test("revocation cannot bypass an unavailable quota store or a concurrent change", async () => {
  const f = fixture({ ip: 2 });
  const { id } = await f.create();
  const { shareToken, version } = await f.share(id, 1, "edit");
  const update = f.db.updateItem;
  f.db.updateItem = async () => { throw new Error("Unavailable"); };
  assert.equal((await f.share(id, version, "private")).code, 503);
  f.db.updateItem = update;
  const put = f.db.putItem;
  f.db.putItem = async (input) => {
    f.row(id).version.N = "3";
    return put(input);
  };
  assert.equal((await f.share(id, version, "private")).code, 409);
  assert.equal((await f.request("GET /shared/{id}", { id, token: shareToken })).code, 200);
});

test("collaborator saves preserve ownership and expiry, owner saves renew, deletion revokes access", async (t) => {
  let time = Date.UTC(2026, 11, 17);
  t.mock.method(Date, "now", () => time);
  const f = fixture();
  const { id, expiresAt } = await f.create();
  const { shareToken: token } = await f.share(id, 1, "edit");
  time += 3600 * 1000;
  const edited = { ...session, title: "collaborator edit" };
  const data = { version: 2, session: edited, ownerSub: bob.sub, access: "private", expiresAt: 0 };
  const update = await f.request("PUT /shared/{id}", { id, data, token, claims: bob });
  assert.deepEqual(update, {
    code: 200, id, title: edited.title, genomeId: "hg38", access: "edit", version: 3, expiresAt,
  });
  assert.equal(f.row(id).ownerSub.S, alice.sub);
  assert.equal(f.objects.size, 1);
  assert.equal((await f.request("PUT /shared/{id}", { id, token, data })).code, 409);
  assert.equal((await f.share(id, 2, "private")).code, 409);
  const renewed = await f.request("PUT /me/sessions/{id}", { id, data: { version: 3, session } });
  assert.equal(renewed.expiresAt, expiresAt + 3600);
  assert.equal((await f.request("GET /shared/{id}", { id, token })).version, 4);
  const remove = (version) => f.request("DELETE /me/sessions/{id}", { id, data: { version } });
  assert.equal((await remove(3)).code, 409);
  assert.deepEqual(await remove(4), { code: 200, deleted: true });
  assert.equal(f.rows.size + f.objects.size, 0);
  assert.equal((await f.request("GET /shared/{id}", { id, token })).code, 404);
});

test("revocation during a shared read or upload prevents stale access and cleans up staged objects", async () => {
  const f = fixture();
  const { id } = await f.create();
  const { shareToken: token } = await f.share(id, 1, "edit");
  const put = f.s3.putObject;
  f.s3.putObject = async (input) => {
    await put(input);
    assert.equal((await f.share(id, 2, "private")).code, 200);
  };
  const stale = await f.request("PUT /shared/{id}", { id, token, data: { session, version: 2 } });
  assert.equal(stale.code, 409);
  assert.equal(f.row(id).access.S, "private");
  assert.equal(f.objects.size, 1);
  const next = await f.share(id, 3, "view");
  const get = f.s3.getObject;
  f.s3.getObject = async (input) => {
    const object = await get(input);
    await f.share(id, 4, "private");
    return object;
  };
  assert.equal((await f.request("GET /shared/{id}", { id, token: next.shareToken })).code, 404);
});

test("invalid input cannot stage snapshots or change permissions", async () => {
  const f = fixture();
  for (const value of [
    { ...session, title: "a".repeat(1025) }, { ...session, genomeId: "🧬".repeat(257) },
    { ...session, tracks: [{ type: "wig", fileObj: {} }] }, { ...session, tracks: [null] },
  ]) assert.equal((await f.create(value)).code, 400);
  assert.equal((await f.create({ ...session, title: "x".repeat(2097152) })).code, 413);
  const { id } = await f.create();
  assert.equal((await f.share(id, 1, "public")).code, 400);
  assert.equal((await f.share(id, null, "edit")).code, 400);
  assert.equal((await f.request("DELETE /me/sessions/{id}", { id, data: {} })).code, 400);
  assert.equal(f.objects.size, 1);
  assert.equal(f.row(id).version.N, "1");
});

test("TinyURL never forwards embedded account credentials or sharing links", async () => {
  for (const options of [
    { shareToken: "private" }, { url: origin + "/#shared=" + "a".repeat(32) + "." + "s".repeat(43) },
    { access_token: "private" }, { idToken: "private" }, { refreshToken: "private" },
  ]) {
    const bytes = Buffer.from(JSON.stringify({ ...session, tracks: [{ type: "bigwig", options }] }));
    const blob = bytes.toString("base64").replaceAll("+", ".").replaceAll("/", "_").replaceAll("=", "-");
    const response = await handleShortLink({
      headers: { origin }, body: JSON.stringify({ url: origin + "/browser/?blob=" + blob }),
    }, { getToken: assert.fail, fetchImpl: assert.fail });
    assert.equal(response.statusCode, 400);
  }
});
