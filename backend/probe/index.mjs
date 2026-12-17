import { DynamoDB } from "@aws-sdk/client-dynamodb";
import { S3 } from "@aws-sdk/client-s3";
import { checkStorage } from "./storage.mjs";

const db = new DynamoDB({ maxAttempts: 2 });
const s3 = new S3({ maxAttempts: 2 });

// Direct, IAM-authorized invocation only. Never accept payloads, resource names
// or keys from the invocation event.
export function handler() {
  return checkStorage(db, s3, process.env.TABLE_NAME, process.env.BUCKET_NAME);
}
