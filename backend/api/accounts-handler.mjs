import { DynamoDB } from "@aws-sdk/client-dynamodb";
import { S3 } from "@aws-sdk/client-s3";
import { endpoint } from "./request.mjs";
import { accountRoutes, handleAccount } from "./accounts/service.mjs";

const db = new DynamoDB({ maxAttempts: 1 });
const storage = {
  db,
  s3: new S3({ maxAttempts: 2 }),
  tableName: process.env.TABLE_NAME,
  bucketName: process.env.BUCKET_NAME,
};

export const handler = endpoint("accounts", accountRoutes, db, (event) =>
  handleAccount(event, storage),
);
