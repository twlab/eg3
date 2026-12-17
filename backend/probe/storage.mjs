import { randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";

// Exercise the intended split between metadata and a private compressed
// snapshot with generated test data. Always clean up successful writes.
export async function checkStorage(db, s3, tableName, bucketName) {
  const id = randomUUID();
  const row = {
    TableName: tableName,
    Key: { pk: { S: `probe#${id}` }, sk: { S: "snapshot" } },
  };
  const object = { Bucket: bucketName, Key: `probe/${id}.json.gz` };
  const payload = JSON.stringify({ id, tracks: [] });
  const cleanup = [];
  let step = "write snapshot";
  let failure;

  try {
    await s3.putObject({
      ...object,
      Body: gzipSync(payload),
      ContentType: "application/json",
      ContentEncoding: "gzip",
      IfNoneMatch: "*",
    });
    cleanup.push(() => s3.deleteObject(object));

    step = "write metadata";
    await db.putItem({
      TableName: tableName,
      Item: {
        ...row.Key,
        objectKey: { S: object.Key },
        expiresAt: { N: String(Math.floor(Date.now() / 1000) + 3600) },
      },
      ConditionExpression: "attribute_not_exists(pk)",
    });
    cleanup.push(() => db.deleteItem(row));

    step = "read metadata";
    const { Item } = await db.getItem({ ...row, ConsistentRead: true });
    if (Item?.objectKey?.S !== object.Key) throw new Error();

    step = "read snapshot";
    const { Body } = await s3.getObject(object);
    const bytes = await Body.transformToByteArray();
    if (gunzipSync(bytes).toString("utf8") !== payload) throw new Error();
  } catch {
    // Keep AWS error details, resource names and content out of the response.
    failure = step;
  }

  const results = await Promise.allSettled(cleanup.map(async (remove) => remove()));
  if (results.some((result) => result.status === "rejected")) {
    failure = failure ? `${failure} and cleanup` : "cleanup";
  }
  if (failure) throw new Error(`Storage check failed during ${failure}`);
  return { status: "ok", dynamodb: "ok", s3: "ok", cleanup: "ok" };
}
