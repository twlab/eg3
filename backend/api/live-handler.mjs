import { DynamoDB } from "@aws-sdk/client-dynamodb";
import { liveEndpoint } from "./live/service.mjs";

export const handler = liveEndpoint(new DynamoDB({ maxAttempts: 1 }));
