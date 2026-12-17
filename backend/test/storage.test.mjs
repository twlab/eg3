import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { checkStorage } from "../probe/storage.mjs";

function fixture() {
  const calls = [];
  let item, object;
  const db = {
    async putItem(input) {
      calls.push("putItem");
      item = input;
    },
    async getItem(input) {
      calls.push("getItem");
      assert.equal(input.ConsistentRead, true);
      return { Item: item.Item };
    },
    async deleteItem(input) {
      calls.push("deleteItem");
      assert.deepEqual(input.Key, { pk: item.Item.pk, sk: item.Item.sk });
    },
  };
  const s3 = {
    async putObject(input) {
      calls.push("putObject");
      object = input;
    },
    async getObject(input) {
      calls.push("getObject");
      assert.equal(input.Key, object.Key);
      return {
        Body: {
          async transformToByteArray() {
            return object.Body;
          },
        },
      };
    },
    async deleteObject(input) {
      calls.push("deleteObject");
      assert.equal(input.Key, object.Key);
    },
  };
  return {
    db,
    s3,
    calls,
    run: () => checkStorage(db, s3, "table", "bucket"),
    stored: () => ({ item, object }),
  };
}

test("the probe verifies a unique compressed snapshot, metadata and cleanup", async () => {
  const f = fixture();
  const before = Math.floor(Date.now() / 1000);
  assert.deepEqual(await f.run(), { status: "ok", dynamodb: "ok", s3: "ok", cleanup: "ok" });
  const { item, object } = f.stored();
  const { id } = JSON.parse(gunzipSync(object.Body));
  assert.equal(object.Bucket, "bucket");
  assert.equal(object.Key, `probe/${id}.json.gz`);
  assert.equal(object.IfNoneMatch, "*");
  assert.equal(item.TableName, "table");
  assert.equal(item.Item.pk.S, `probe#${id}`);
  assert.equal(item.Item.objectKey.S, object.Key);
  assert.equal(item.ConditionExpression, "attribute_not_exists(pk)");
  assert.ok(Number(item.Item.expiresAt.N) >= before + 3600);
  assert.ok(Number(item.Item.expiresAt.N) <= Math.floor(Date.now() / 1000) + 3600);
  assert.deepEqual(f.calls, [
    "putObject",
    "putItem",
    "getItem",
    "getObject",
    "deleteObject",
    "deleteItem",
  ]);
  await f.run();
  assert.notEqual(f.stored().object.Key, object.Key);
});

test("failed creates never delete another invocation's data", async () => {
  const collision = async () => {
    throw new Error("internal details");
  };
  const first = fixture();
  first.s3.putObject = collision;
  await assert.rejects(first.run(), { message: "Storage check failed during write snapshot" });
  assert.deepEqual(first.calls, []);
  const second = fixture();
  second.db.putItem = collision;
  await assert.rejects(second.run(), { message: "Storage check failed during write metadata" });
  assert.deepEqual(second.calls, ["putObject", "deleteObject"]);
});

test("a mismatched key cannot redirect the probe and both stores are cleaned", async () => {
  const f = fixture();
  f.db.getItem = async () => ({ Item: { objectKey: { S: "sessions/unrelated" } } });
  await assert.rejects(f.run(), /read metadata/);
  assert.deepEqual(f.calls, ["putObject", "putItem", "deleteObject", "deleteItem"]);
});

test("corruption and cleanup failures are reported without skipping other cleanup", async () => {
  const f = fixture();
  f.s3.getObject = async () => ({ Body: { transformToByteArray: async () => Buffer.from("bad") } });
  f.s3.deleteObject = async () => {
    throw new Error("internal details");
  };
  await assert.rejects(f.run(), {
    message: "Storage check failed during read snapshot and cleanup",
  });
  assert.ok(f.calls.includes("deleteItem"));
  const other = fixture();
  other.db.deleteItem = async () => {
    throw new Error("internal details");
  };
  await assert.rejects(other.run(), { message: "Storage check failed during cleanup" });
  assert.ok(other.calls.includes("deleteObject"));
});
