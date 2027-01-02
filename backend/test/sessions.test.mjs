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
      "editHash = :edit AND #v = :version AND expiresAt > :now",
    );
    assert.equal(input.ExpressionAttributeNames["#v"], "version");
    if (
      previous?.version.N !== fields[":version"].N ||
      previous.editHash.S !== fields[":edit"].S ||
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
      { db, s3, tableName: "table", bucketName: "bucket" },
    );
    return { code: response.statusCode, ...JSON.parse(response.body) };
  }
  const create = (view = session) => request("POST", { data: { session: view } });
  return { request, create, db, s3, objects, rows };
}

test("guest sessions keep a built-in comparison and reject external or mismatched graph settings", async () => {
  const f = fixture();
  const pangenome = {
    graph: "hprc-2.1", assembly: "hg38", position: session.viewRegion,
    lanes: ["HG00438#2", "HG00438#1"], mode: "epigenome", layers: ["ont", "rna"],
    overlay: true, cpg: { row: 0, key: "13−:4/13−:5" },
  };
  const view = { ...session, pangenome };
  const { id, editToken } = await f.create(view);
  assert.deepEqual((await f.request("GET", { id, token: editToken })).session, view);
  for (const patch of [
    { tracks: [{ url: "https://lab.example/track" }] }, { graph: "file:///genome.gbz.db" },
    { assembly: "hg19" }, { layers: ["https://lab.example/private"] },
    { cpg: { row: 0, key: 500 } }, { cpg: { row: 0, key: 10, url: "private" } },
  ]) {
    assert.equal((await f.create({ ...session, pangenome: { ...pangenome, ...patch } })).code, 400);
  }
  assert.equal((await f.create({ ...view, customGenome: true })).code, 400);
  assert.equal(f.objects.size, 1);
});

test("creation issues a single edit token, storing only its hash and a portable snapshot", async () => {
  const f = fixture();
  const created = await f.create({
    ...session,
    bundleId: "old-bundle",
    id: "local",
    customTracksPool: ["unrelated"],
    tracks: [{
      ...session.tracks[0],
      id: "local-id",
      editToken: "private",
      authorization: "secret",
      options: { flip: true, editToken: "secret", presenterToken: "live-secret" },
    }],
  });
  const { id, editToken, expiresAt } = created;
  assert.deepEqual(created, { code: 201, id, editToken, version: 1, expiresAt });
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.match(editToken, /^[a-zA-Z0-9_-]{43}$/);
  const row = f.rows.get("session#" + id);
  assert.equal(row.sk.S, "metadata");
  assert.match(row.editHash.S, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(row).includes(editToken), false);
  assert.equal(JSON.stringify(row).includes("hg38"), false);
  assert.ok(row.objectKey.S.startsWith("sessions/" + id + "/"));
  assert.deepEqual(JSON.parse(gunzipSync(f.objects.get(row.objectKey.S))), session);
  assert.deepEqual(await f.request("GET", { id, token: editToken }), {
    code: 200,
    session,
    version: 1,
    expiresAt,
  });
});

test("absent, malformed and unrelated links cannot read or modify a session", async () => {
  const f = fixture();
  const { id, editToken } = await f.create();
  const other = await f.create();
  assert.notEqual(editToken, other.editToken);
  const missing = await f.request("GET", { id: "0".repeat(32), token: editToken });
  assert.equal(missing.code, 404);
  f.s3.getObject = f.s3.putObject = async () => {
    throw new Error("unexpected access");
  };
  for (const method of ["GET", "PUT"]) {
    for (const token of [null, "invalid", other.editToken]) {
      const data = { version: 1, session, editToken };
      const request = { id, token, data, rawQueryString: "editToken=" + editToken };
      assert.deepEqual(await f.request(method, request), missing);
    }
  }
  assert.deepEqual(await f.request("GET", { id: "../x", token: editToken }), missing);
});

test("anyone with the link can update it but cannot delete it or overwrite newer versions", async () => {
  const f = fixture();
  const { id, editToken, expiresAt } = await f.create();
  const link = { id, token: editToken };
  const changed = { ...session, title: "updated" };
  const data = { version: 1, session: changed };
  assert.equal((await f.request("PUT", { ...link, data: { session } })).code, 400);
  assert.deepEqual(await f.request("PUT", { ...link, data }), {
    code: 200,
    version: 2,
    expiresAt,
  });
  assert.equal((await f.request("PUT", { ...link, data })).code, 409);
  assert.equal((await f.request("DELETE", { ...link, data: { version: 2 } })).code, 404);
  assert.deepEqual((await f.request("GET", link)).session, changed);
  assert.equal(f.objects.size, 1);
  assert.equal(f.rows.size, 1);
});

test("the link expires 90 days from creation, even after a last-minute edit", async (t) => {
  const f = fixture();
  let time = Date.UTC(2026, 11, 17);
  t.mock.method(Date, "now", () => time);
  const { id, editToken, expiresAt } = await f.create();
  const link = { id, token: editToken };
  assert.equal(expiresAt, time / 1000 + 90 * 86400);
  time = expiresAt * 1000 - 1000;
  assert.equal((await f.request("GET", link)).code, 200);
  const data = { version: 1, session, expiresAt: expiresAt + 86400 };
  const saved = await f.request("PUT", { ...link, data });
  assert.equal(saved.code, 200);
  assert.equal(saved.expiresAt, expiresAt);
  time += 1000;
  for (const method of ["GET", "PUT"]) {
    const result = await f.request(method, { ...link, data: { version: 2, session } });
    assert.equal(result.code, 404);
  }
  // Expiry is enforced even if DynamoDB and S3 have not cleaned up yet.
  assert.equal(f.rows.size, 1);
  assert.equal(f.objects.size, 1);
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
  const { id, editToken: token } = await f.create();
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
  const { id, editToken: token } = await f.create();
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
  const { id, editToken: token } = await f.create();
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
