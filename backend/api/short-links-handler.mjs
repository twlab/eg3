import { DynamoDB } from "@aws-sdk/client-dynamodb";
import { SecretsManager } from "@aws-sdk/client-secrets-manager";
import { endpoint } from "./request.mjs";
import { handleShortLink } from "./short-links/service.mjs";

const db = new DynamoDB({ maxAttempts: 1 });
const secrets = new SecretsManager({ maxAttempts: 2 });
let token;
let refreshAt = 0;

async function getToken() {
  if (Date.now() >= refreshAt) {
    const { SecretString } = await secrets.getSecretValue({ SecretId: process.env.TINYURL_SECRET_ARN });
    token = SecretString?.trim();
    refreshAt = Date.now() + 60_000;
  }
  return token;
}

export const handler = endpoint("short-links", ["POST /short-links"], db, (event) =>
  handleShortLink(event, { getToken, browserPath: process.env.BROWSER_PATH }),
);
