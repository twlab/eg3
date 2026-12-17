import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { handleSession } from "../api/sessions/service.mjs";

const session = {
  genomeId: "hg38",
  title: "Signal 🧬",
  tracks: [{ type: "bigwig", options: { flip: true } }],
  viewRegion: "chr1:1-500",
  selectedRegionSet: null,
  regionSets: [],
  metadataTerms: ["cell"],
};

function rejected() {
  const error = new Error("condition failed");
  error.name = "ConditionalCheckFailedException";
  throw error;
}

function fixture() {
  const rows = new Map();
  const objects = new Map();

  function compare(input, key) {
    const fields = input.ExpressionAttributeValues;
    const previous = rows.get(key);
    if (!fields) {
      assert.equal(input.ConditionExpression, "attribute_not_exists(pk)");
      if (previous) rejected();
      return;
    }
    assert.equal(
      input.ConditionExpression,
      "ownerHash = :owner AND #v = :version AND expiresAt > :now",
    );
    assert.equal(input.ExpressionAttributeNames["#v"], "version");
    if (
      previous?.version.N !== fields[":version"].N ||
      previous.ownerHash.S !== fields[":owner"].S ||
      Number(previous.expiresAt.N) <= Number(fields[":now"].N)
    )
      rejected();
  }

  const db = {
    async putItem(input) {
      const key = input.Item.pk.S;
      compare(input, key);
      rows.set(key, input.Item);
    },
    async getItem({ Key, ConsistentRead }) {
      assert.equal(ConsistentRead, true);
      assert.equal(Key.sk.S, "metadata");
      return { Item: rows.get(Key.pk.S) };
    },
    async deleteItem(input) {
      compare(input, input.Key.pk.S);
      rows.delete(input.Key.pk.S);
    },
  };
  const s3 = {
    async putObject({ Key, Body, IfNoneMatch, ContentEncoding }) {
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

  async function request(method, { id, token, data, ...overrides } = {}) {
    const response = await handleSession(
      {
        routeKey: method === "POST" ? "POST /sessions" : method + " /sessions/{id}",
        pathParameters: { id },
        headers: token ? { authorization: "Bearer " + token } : {},
        body: JSON.stringify(data),
        ...overrides,
      },
      { db, s3, tableName: "table", bucketName: "bucket", ttlDays: 30 },
    );
    return { code: response.statusCode, ...JSON.parse(response.body) };
  }
  const create = (view = session) => request("POST", { data: { session: view } });
  return { request, create, db, s3, objects, rows };
}

test("creation stores only hashed capabilities and a compressed, portable snapshot", async () => {
  const f = fixture();
  const before = Math.floor(Date.now() / 1000);
  const created = await f.create({
    ...session,
    bundleId: "old-bundle",
    id: "local",
    customTracksPool: ["unrelated"],
    ownerToken: "secret",
    tracks: [{ ...session.tracks[0], id: "local-id", readToken: "private" }],
  });
  const { id, ownerToken, readToken, expiresAt } = created;
  assert.equal(created.code, 201);
  assert.equal(created.version, 1);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.match(ownerToken, /^[a-zA-Z0-9_-]{43}$/);
  assert.match(readToken, /^[a-zA-Z0-9_-]{43}$/);
  assert.notEqual(ownerToken, readToken);
  assert.ok(expiresAt >= before + 30 * 86400);
  const row = f.rows.get("session#" + id);
  assert.equal(row.sk.S, "metadata");
  assert.equal(JSON.stringify(row).includes(readToken), false);
  assert.equal(JSON.stringify(row).includes(ownerToken), false);
  assert.equal(JSON.stringify(row).includes("hg38"), false);
  assert.ok(row.objectKey.S.startsWith("sessions/" + id + "/"));
  assert.deepEqual(JSON.parse(gunzipSync(f.objects.get(row.objectKey.S))), session);
  for (const [token, access] of [
    [readToken, "viewer"],
    [ownerToken, "owner"],
  ]) {
    assert.deepEqual(await f.request("GET", { id, token }), {
      code: 200,
      access,
      session,
      version: 1,
      expiresAt,
    });
  }
});

test("absent, malformed, unrelated and expired capabilities cannot disclose a session", async () => {
  const f = fixture();
  const { id, readToken, ownerToken } = await f.create();
  const other = await f.create();
  const missing = await f.request("GET", { id: "0".repeat(32), token: readToken });
  assert.equal(missing.code, 404);
  f.s3.getObject = async () => {
    throw new Error("unexpected access");
  };
  for (const token of [null, "invalid", other.ownerToken, other.readToken]) {
    assert.deepEqual(await f.request("GET", { id, token }), missing);
  }
  assert.deepEqual(await f.request("GET", { id: "../x", token: readToken }), missing);
  f.rows.get("session#" + id).expiresAt.N = String(Math.floor(Date.now() / 1000));
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.deepEqual(
      await f.request(method, { id, token: ownerToken, data: { version: 1, session } }),
      missing,
    );
  }
  assert.equal(f.objects.size, 2);
});

test("only owners can replace and delete, preserving the reader link and original expiry", async () => {
  const f = fixture();
  const { id, readToken, ownerToken, expiresAt } = await f.create();
  const changed = { ...session, title: "updated" };
  const data = { version: 1, session: changed };
  for (const method of ["PUT", "DELETE"]) {
    assert.equal((await f.request(method, { id, token: readToken, data })).code, 403);
    assert.equal((await f.request(method, { id, token: ownerToken, data: { session } })).code, 400);
  }
  const owner = { id, token: ownerToken };
  assert.deepEqual(await f.request("PUT", { ...owner, data }), {
    code: 200,
    version: 2,
    expiresAt,
  });
  assert.equal(f.objects.size, 1);
  assert.deepEqual((await f.request("GET", { id, token: readToken })).session, changed);
  for (const method of ["PUT", "DELETE"]) {
    assert.equal((await f.request(method, { ...owner, data })).code, 409);
  }
  assert.deepEqual(await f.request("DELETE", { ...owner, data: { version: 2 } }), {
    code: 200,
    deleted: true,
  });
  assert.equal(f.rows.size, 0);
  assert.equal(f.objects.size, 0);
  assert.equal((await f.request("GET", { id, token: readToken })).code, 404);
});

test("malformed, invalid and oversized requests fail before any writes", async () => {
  const f = fixture();
  for (const data of [
    null, {}, { genomeId: " ", tracks: [] }, { ...session, tracks: [null] },
    { ...session, tracks: [{ type: 42 }] },
    { ...session, tracks: [{ type: "matplot", tracks: [{ name: "local", fileObj: {} }] }] },
    { ...session, tracks: [{ type: "bigwig", url: {}, tracks: true }] },
    { ...session, highlights: {} },
    { ...session, metadataTerms: "invalid" },
    { ...session, regionSets: true },
    { ...session, viewRegion: {} },
  ]) {
    assert.equal((await f.create(data)).code, 400);
  }
  assert.equal((await f.request("POST", { body: "{" })).code, 400);
  assert.equal((await f.create({ ...session, title: "🧬".repeat(524288) })).code, 413);
  assert.equal(f.rows.size + f.objects.size, 0);
  const body = Buffer.from(JSON.stringify({ session })).toString("base64");
  assert.equal((await f.request("POST", { body, isBase64Encoded: true })).code, 201);
});

test("concurrent saves leave one winner and remove the losing staging object", async () => {
  const f = fixture();
  const { id, ownerToken: token } = await f.create();
  const results = await Promise.all(
    ["a", "b"].map((title) =>
      f.request("PUT", { id, token, data: { version: 1, session: { ...session, title } } }),
    ),
  );
  assert.deepEqual(results.map((x) => x.code).sort(), [200, 409]);
  assert.equal(f.objects.size, 1);
  assert.equal(
    (await f.request("GET", { id, token })).session.title,
    results[0].code === 200 ? "a" : "b",
  );
});

test("an expiry during upload blocks metadata changes and cleans the losing object", async () => {
  const f = fixture();
  const { id, ownerToken: token } = await f.create();
  const put = f.s3.putObject;
  f.s3.putObject = async (input) => {
    await put(input);
    f.rows.get("session#" + id).expiresAt.N = "0";
  };
  const result = await f.request("PUT", { id, token, data: { version: 1, session } });
  assert.equal(result.code, 404);
  assert.equal(f.objects.size, 1);
});

test("a lost commit response or SDK retry cannot delete a committed object", async () => {
  const f = fixture();
  const { id, ownerToken: token } = await f.create();
  const put = f.db.putItem;
  const save = (version) => f.request("PUT", { id, token, data: { version, session } });
  f.db.putItem = async (input) => {
    await put(input);
    rejected();
  };
  assert.equal((await save(1)).version, 2);
  assert.equal(f.objects.size, 1);
  f.db.putItem = async (input) => {
    await put(input);
    throw new Error("timeout");
  };
  await assert.rejects(save(2), /timeout/);
  assert.equal((await f.request("GET", { id, token })).version, 3);
});
