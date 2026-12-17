import { DynamoDB } from "@aws-sdk/client-dynamodb";
import { S3 } from "@aws-sdk/client-s3";
import { endpoint } from "./request.mjs";
import { handleSession } from "./sessions/service.mjs";

const db = new DynamoDB({ maxAttempts: 1 });
const storage = {
  db,
  s3: new S3({ maxAttempts: 2 }),
  tableName: process.env.TABLE_NAME,
  bucketName: process.env.BUCKET_NAME,
  ttlDays: Number(process.env.SESSION_TTL_DAYS),
};

export const handler = endpoint(
  "sessions",
  ["POST /sessions", "GET /sessions/{id}", "PUT /sessions/{id}", "DELETE /sessions/{id}"],
  db,
  (event) => handleSession(event, storage),
);
