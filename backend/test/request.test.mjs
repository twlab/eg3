import { strict as assert } from "node:assert";
import { test } from "node:test";
import { endpoint } from "../api/request.mjs";

const origin = "https://mirror.example.org";
const config = {
  ALLOWED_ORIGINS: "https://primary.example.org," + origin,
  TABLE_NAME: "counters",
  IP_DAILY_LIMIT: "1",
  DAILY_LIMIT: "2",
};
const routes = ["POST /sessions", "PUT /sessions/{id}", "GET /sessions/{id}", "DELETE /sessions/{id}"];

function event(routeKey = routes[0], sourceIp = "192.0.2.1") {
  return {
    routeKey,
    headers: { origin, "content-type": "application/json; charset=utf-8" },
    requestContext: { http: { sourceIp } },
  };
}

function check(response, status) {
  assert.equal(response.statusCode, status);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.headers["content-type"], "application/json");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  return JSON.parse(response.body);
}

test("rejects unknown routes, untrusted origins and non-JSON writes before charging quota", async () => {
  let calls = 0;
  const count = () => calls++;
  const request = endpoint("sessions", routes, { updateItem: count }, count, config);
  check(await request(event("POST /short-links")), 404);
  check(await request({ routeKey: "GET /sessions/{id}" }), 403);
  for (const value of ["null", origin + ".invalid", "http://mirror.example.org", origin + ":444"]) {
    const input = event();
    input.headers.origin = value;
    check(await request(input), 403);
  }
  for (const route of ["POST /sessions", "PUT /sessions/{id}", "DELETE /sessions/{id}"]) {
    const input = event(route);
    for (const type of [undefined, "text/plain", "application/jsonp"]) {
      input.headers["content-type"] = type;
      check(await request(input), 415);
    }
  }
  const missingIp = event();
  delete missingIp.requestContext;
  check(await request(missingIp), 429);
  assert.equal(calls, 0);
});

test("reads and deletes do not consume write quota and responses cannot enable caching", async () => {
  let charges = 0;
  const db = { updateItem: () => charges++ };
  const request = endpoint("sessions", routes, db, (input) => ({
    statusCode: 200,
    body: JSON.stringify(input.routeKey),
    headers: { "cache-control": "public" },
  }), config);
  const get = event("GET /sessions/{id}");
  delete get.headers["content-type"];
  const del = event("DELETE /sessions/{id}");
  for (const input of [get, del]) {
    assert.equal(check(await request(input), 200), input.routeKey);
  }
  assert.equal(charges, 0);
});

test("write limits apply per gateway IP before the shared limit and reset per service at midnight UTC", async (t) => {
  let now = Date.UTC(2026, 4, 1, 23, 59, 59);
  t.mock.method(Date, "now", () => now);
  const day = Math.floor(now / 86_400_000);
  const counts = new Map();
  const updates = [];
  const db = {
    async updateItem(input) {
      updates.push(input);
      const key = JSON.stringify(input.Key);
      const count = counts.get(key) ?? 0;
      if (count >= Number(input.ExpressionAttributeValues[":limit"].N)) {
        throw Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
      }
      counts.set(key, count + 1);
    },
  };
  let handled = 0;
  function handle() {
    handled++;
    return { statusCode: 200, body: "{}" };
  }
  const save = endpoint("sessions", routes, db, handle, config);
  const shorten = endpoint("short-links", ["POST /short-links"], db, handle, config);
  check(await save(event()), 200);
  const [ip, global] = updates;
  assert.match(ip.Key.sk.S, /^ip#[0-9a-f]{64}$/);
  assert.equal(global.Key.sk.S, "global");
  for (const input of [ip, global]) {
    assert.equal(input.TableName, config.TABLE_NAME);
    assert.equal(input.Key.pk.S, `quota#sessions#${day}`);
    assert.equal(input.ConditionExpression, "attribute_not_exists(#count) OR #count < :limit");
    assert.equal(input.UpdateExpression, "SET expiresAt = :expiry ADD #count :one");
    assert.equal(input.ExpressionAttributeNames["#count"], "attempts");
    assert.deepEqual(input.ExpressionAttributeValues, {
      ":limit": { N: input === ip ? config.IP_DAILY_LIMIT : config.DAILY_LIMIT },
      ":one": { N: "1" },
      ":expiry": { N: String((day + 2) * 86400) },
    });
  }

  const repeated = event("PUT /sessions/{id}");
  repeated.headers["x-forwarded-for"] = "192.0.2.9";
  check(await save(repeated), 429);
  assert.equal(updates.length, 3);
  assert.deepEqual(updates[2].Key, ip.Key);
  check(await save(event("PUT /sessions/{id}", "192.0.2.2")), 200);
  check(await save(event("POST /sessions", "192.0.2.3")), 429);
  assert.deepEqual(updates.at(-1).Key, global.Key);
  check(await shorten(event("POST /short-links")), 200);
  assert.equal(updates.at(-1).Key.pk.S, `quota#short-links#${day}`);
  now += 1000;
  check(await save(event()), 200);
  assert.equal(updates.at(-2).Key.pk.S, `quota#sessions#${day + 1}`);
  assert.notEqual(updates.at(-2).Key.sk.S, ip.Key.sk.S);
  assert.equal(handled, 4);
});

test("quota storage errors stop writes and internal exceptions never reach the browser", async () => {
  const fail = async () => { throw new Error("private error details"); };
  let handled = 0;
  const unavailable = endpoint("sessions", routes, { updateItem: fail }, () => handled++, config);
  const broken = endpoint("sessions", routes, { updateItem: async () => {} }, fail, config);
  for (const request of [unavailable, broken]) {
    assert.deepEqual(check(await request(event()), 503), { error: "Service unavailable" });
  }
  assert.equal(handled, 0);
});
