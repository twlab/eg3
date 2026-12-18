import { createHash } from "node:crypto";

const headers = {
  "cache-control": "no-store",
  "content-type": "application/json",
  "x-content-type-options": "nosniff",
};

function error(statusCode, message) {
  return { statusCode, headers, body: JSON.stringify({ error: message }) };
}

// IP first so a single client cannot exhaust everyone's allowance. Counters
// bound attempts, including unsuccessful writes. Each resets at midnight UTC.
async function allowWrite(db, config, service, address) {
  if (!address) return false;
  const day = Math.floor(Date.now() / 86400000);
  const ip = createHash("sha256").update(day + ":" + address).digest("hex");
  for (const [key, limit] of [["ip#" + ip, config.IP_DAILY_LIMIT], ["global", config.DAILY_LIMIT]]) {
    try {
      await db.updateItem({
        TableName: config.TABLE_NAME,
        Key: { pk: { S: `quota#${service}#${day}` }, sk: { S: key } },
        ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
        UpdateExpression: "SET expiresAt = :expiry ADD #count :one",
        ExpressionAttributeNames: { "#count": "attempts" },
        ExpressionAttributeValues: {
          ":limit": { N: limit },
          ":one": { N: "1" },
          ":expiry": { N: String((day + 2) * 86400) },
        },
      });
    } catch (cause) {
      if (cause.name === "ConditionalCheckFailedException") return false;
      throw cause;
    }
  }
  return true;
}

export function endpoint(
  service, routes, db, handle, config = process.env, { quotaMethods = ["POST", "PUT"], onQuotaExceeded } = {},
) {
  const origins = config.ALLOWED_ORIGINS?.split(",") ?? [];
  return async (event) => {
    try {
      if (!routes.includes(event.routeKey)) return error(404, "Not found");
      // API Gateway v2 lowercases request header names. Origin checks limit
      // browser access; the session service verifies credentials separately.
      if (!event.headers?.origin || !origins.includes(event.headers.origin)) {
        return error(403, "Origin not allowed");
      }
      const method = event.routeKey.split(" ")[0];
      if (method !== "GET" && !/^application\/json(?:\s*;|$)/i.test(event.headers["content-type"] ?? "")) {
        return error(415, "Expected JSON");
      }
      const address = event.requestContext?.http?.sourceIp;
      let result;
      if (quotaMethods.includes(method) && !(await allowWrite(db, config, service, address))) {
        const limit = error(429, "Daily limit reached");
        // Only a full counter permits a service-specific recovery action.
        // Missing gateway metadata and storage errors still fail closed.
        if (!address || !onQuotaExceeded) return limit;
        result = await onQuotaExceeded(event, limit);
      } else {
        result = await handle(event);
      }
      return { ...result, headers: { ...result.headers, ...headers } };
    } catch {
      return error(503, "Service unavailable");
    }
  };
}
