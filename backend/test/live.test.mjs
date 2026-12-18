import assert from "node:assert/strict";
import { test } from "node:test";
import { liveEndpoint, liveRoutes } from "../api/live/service.mjs";
import { isLiveTrack, isLiveUrl, isLiveView } from "../api/live/view.mjs";
import { digest } from "../api/sessionStorage.mjs";

const origin = "https://mirror.example.org";
const alice = { sub: "presenter-a", token_use: "access" };
const bob = { sub: "presenter-b", token_use: "access" };
const view = {
  genomeId: "hg38", viewRegion: "chr7:27050000-27100000",
  tracks: [
    { id: 1, name: "Ruler", type: "ruler", url: "" },
    { id: 2, type: "bed", name: "Enhancers", flip: true, url: "https://data.example.org/peaks.gz",
      indexUrl: "https://data.example.org/peaks.gz.tbi", options: { color: "#0a0", height: 30 } },
  ],
  highlights: [{ start: 10, end: 200, display: true, color: "red" }],
};
const moved = { ...view, viewRegion: "chr7:27000000-27200000" };
const [create, read, update, end, guestCreate, guestUpdate, guestEnd] = liveRoutes;

function fixture() {
  const rooms = new Map();
  const quotas = new Map();
  const guestQuotas = new Map();
  function fail(Item) {
    throw Object.assign(new Error("private details"), {
      name: "ConditionalCheckFailedException", Item: structuredClone(Item),
    });
  }
  function check(input) {
    const item = rooms.get(input.Key.pk.S);
    const values = input.ExpressionAttributeValues;
    assert.equal(input.ReturnValuesOnConditionCheckFailure, "ALL_OLD");
    const guest = input.ConditionExpression.startsWith("presenterHash =");
    const [field, other] = guest ? ["presenterHash", "presenterSub"] : ["presenterSub", "presenterHash"];
    assert.equal(input.ConditionExpression,
      `${field} = :owner AND attribute_not_exists(${other}) AND #v = :version AND expiresAt > :now`);
    assert.equal(input.ExpressionAttributeNames["#v"], "version");
    if (!item || item[other] || item[field]?.S !== values[":owner"].S ||
        item.version.N !== values[":version"].N ||
        Number(item.expiresAt.N) <= Number(values[":now"].N)) fail(item);
    return item;
  }
  const db = {
    async getItem({ Key, ConsistentRead }) {
      assert.equal(ConsistentRead, true);
      assert.equal(Key.sk.S, "room");
      return { Item: structuredClone(rooms.get(Key.pk.S)) };
    },
    async putItem({ Item, ConditionExpression }) {
      assert.match(Item.pk.S, /^live#[0-9a-f]{32}$/);
      assert.equal(Item.sk.S, "room");
      assert.equal(ConditionExpression, "attribute_not_exists(pk)");
      if (rooms.has(Item.pk.S)) fail();
      rooms.set(Item.pk.S, structuredClone(Item));
    },
    async updateItem(input) {
      const values = input.ExpressionAttributeValues;
      if (input.Key.pk.S.startsWith("quota#")) {
        assert.match(input.Key.pk.S, /^quota#live#(?:guest#)?\d+$/);
        const counters = input.Key.pk.S.startsWith("quota#live#guest#") ? guestQuotas : quotas;
        const key = input.Key.sk.S;
        const count = counters.get(key) ?? 0;
        if (count >= Number(values[":limit"].N)) fail();
        counters.set(key, count + 1);
        return;
      }
      const item = check(input);
      assert.equal(input.UpdateExpression, "SET #data = :snapshot, #v = :next");
      assert.equal(input.ExpressionAttributeNames["#data"], "snapshot");
      assert.equal(input.ReturnValues, "ALL_NEW");
      item.snapshot = values[":snapshot"];
      item.version = values[":next"];
      return { Attributes: structuredClone(item) };
    },
    async deleteItem(input) {
      check(input);
      rooms.delete(input.Key.pk.S);
    },
  };
  const handler = liveEndpoint(db, { TABLE_NAME: "sessions", ALLOWED_ORIGINS: origin });
  async function send(routeKey, { id, data, token = "access-token", claims = alice, query, ...rest } = {}) {
    const reply = await handler({
      routeKey,
      headers: { "content-type": "application/json", ...(token && { authorization: "Bearer " + token }), origin },
      pathParameters: { id },
      requestContext: { authorizer: { jwt: { claims } }, http: { sourceIp: "192.0.2.1" } },
      queryStringParameters: query,
      body: JSON.stringify(data),
      ...rest,
    });
    assert.equal(reply.headers["cache-control"], "no-store");
    if (reply.statusCode === 204) assert.equal(reply.body, undefined);
    return { status: reply.statusCode, ...reply.body && JSON.parse(reply.body) };
  }
  const start = () => send(create, { data: { view } });
  const guest = (route, options) => send(route, { claims: null, token: null, ...options });
  const startGuest = () => guest(guestCreate, { data: { view } });
  const poll = ({ id, viewerToken }, since) => send(read, {
    id, token: viewerToken, claims: null, query: since === undefined ? undefined : { since: String(since) },
  });
  return { start, startGuest, guest, send, poll, rooms, quotas, guestQuotas, db };
}

test("a late viewer gets only the latest snapshot, with no private state or room credentials", async () => {
  const f = fixture();
  const room = await f.start();
  const { id, viewerToken, expiresAt } = room;
  assert.equal(room.status, 201);
  assert.equal(room.presenterToken, undefined);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.match(viewerToken, /^[\w-]{43}$/);
  const item = f.rooms.get("live#" + id);
  assert.equal(item.viewerHash.S, digest(viewerToken));
  assert.ok(!JSON.stringify(item).includes(viewerToken));
  assert.ok(!item.ownerSub);
  assert.equal(item.presenterSub.S, alice.sub);
  assert.deepEqual(await f.poll(room), { status: 200, view, version: 1, expiresAt });
  assert.deepEqual(await f.poll(room, 1), { status: 204 });
  assert.deepEqual(await f.send(update, { id, data: { version: 1, view: moved } }),
    { status: 200, version: 2, expiresAt });
  assert.deepEqual(await f.poll(room, 1), { status: 200, view: moved, version: 2, expiresAt });
  assert.deepEqual(await f.poll(room), await f.poll(room, 1));
  assert.deepEqual(await f.poll(room, 2), { status: 204 });
  assert.equal(f.rooms.size, 1);
});

test("guests receive separate viewer and presenter tokens once and can update and end their room", async () => {
  const f = fixture();
  const room = await f.startGuest();
  const { id, viewerToken, presenterToken, expiresAt } = room;
  assert.deepEqual(room, { status: 201, id, viewerToken, presenterToken, version: 1, expiresAt });
  assert.match(presenterToken, /^[\w-]{43}$/);
  assert.notEqual(presenterToken, viewerToken);
  const item = f.rooms.get("live#" + id);
  assert.equal(item.presenterHash.S, digest(presenterToken));
  assert.equal(item.viewerHash.S, digest(viewerToken));
  assert.ok(!item.presenterSub && !item.ownerSub);
  assert.ok(!JSON.stringify(item).includes(presenterToken));
  assert.ok(!JSON.stringify(item).includes(viewerToken));
  assert.deepEqual(await f.poll(room), { status: 200, view, version: 1, expiresAt });
  assert.equal((await f.poll({ id, viewerToken: presenterToken })).status, 404);

  const write = view => f.guest(guestUpdate, { id, token: presenterToken, data: { version: 1, view } });
  const close = version => f.guest(guestEnd, { id, token: presenterToken, data: { version } });
  const [winner, stale] = await Promise.all([write(moved), write(view)]);
  assert.deepEqual(winner, { status: 200, version: 2, expiresAt });
  assert.deepEqual(stale, { status: 409, error: "Presentation changed", version: 2 });
  assert.deepEqual(await close(1), stale);
  assert.deepEqual(await f.poll(room, 1), { status: 200, view: moved, version: 2, expiresAt });
  assert.equal((await f.poll(room, 2)).status, 204);
  assert.equal((await close(2)).status, 204);
  assert.equal((await f.poll(room)).status, 404);
  assert.equal((await write(view)).status, 404);
  assert.equal((await close(2)).status, 404);
  assert.equal(f.rooms.size, 0);
});

test("viewer, other room and account credentials cannot cross presentation boundaries", async () => {
  const f = fixture();
  const { id, presenterToken, viewerToken } = await f.startGuest();
  const other = await f.startGuest();
  const claims = { ...alice, sub: digest(presenterToken) };
  const account = await f.send(create, { claims, data: { view } });
  const denied = { status: 404, error: "Presentation not found" };
  for (const [route, signedRoute] of [[guestUpdate, update], [guestEnd, end]]) {
    const data = route === guestUpdate ? { version: 1, view: moved } : { version: 1 };
    for (const token of [null, "invalid", viewerToken, other.presenterToken, account.viewerToken]) {
      assert.deepEqual(await f.guest(route, { id, token, data }), denied);
    }
    assert.deepEqual(await f.send(signedRoute, { id, claims, data }), denied);
    assert.deepEqual(await f.guest(route, { id: account.id, token: presenterToken, data }), denied);
    assert.equal((await f.guest(signedRoute, { id, token: presenterToken, data })).status, 401);
    assert.equal((await f.guest(route, { id, data, query: { presenterToken } })).status, 400);
  }
  assert.deepEqual((await f.poll({ id, viewerToken })).view, view);
  assert.deepEqual((await f.poll(account)).view, view);
});

test("guest starts reject credentials and enforce the same origin and snapshot checks", async () => {
  const f = fixture();
  const data = { view };
  const headers = { origin, "content-type": "application/json" };
  for (const authorization of ["", "invalid", "Bearer expired-access-token"]) {
    assert.equal((await f.guest(guestCreate, { data, headers: { ...headers, Authorization: authorization } })).status, 400);
  }
  assert.equal((await f.guest(guestCreate, { data, claims: alice })).status, 400);
  assert.equal((await f.guest(guestCreate, { data, headers: { ...headers, origin: "https://other.example" } })).status, 403);
  assert.equal((await f.guest(guestCreate, { data: { view, presenterToken: "supplied" } })).status, 400);
  assert.equal((await f.guest(guestCreate, { data: { view: { ...view, sessionId: "private" } } })).status, 400);
  assert.equal(f.rooms.size, 0);
});

test("guest starts have separate daily limits and cannot extend the two-hour deadline", async t => {
  let seconds = 1770000000;
  t.mock.method(Date, "now", () => seconds * 1000);
  const f = fixture();
  const room = await f.startGuest();
  const { id, presenterToken: token, expiresAt } = room;
  assert.equal(expiresAt, seconds + 7200);
  for (let i = 1; i < 10; i++) assert.equal((await f.startGuest()).status, 201);
  assert.equal((await f.startGuest()).status, 429);
  assert.equal((await f.start()).status, 201);
  assert.deepEqual([...f.quotas.values()], [1, 1]);
  seconds += 7199;
  const write = version => f.guest(guestUpdate, { id, token, data: { view: moved, version } });
  assert.equal((await write(1)).expiresAt, expiresAt);
  assert.deepEqual((await f.poll(room)).view, moved);
  assert.deepEqual([...f.guestQuotas.values()], [10, 10]);
  seconds++;
  assert.equal((await f.poll(room, 2)).status, 404);
  assert.equal((await write(2)).status, 404);
  assert.equal((await f.guest(guestEnd, { id, token, data: { version: 2 } })).status, 404);
  const other = fixture();
  other.guestQuotas.set("global", 500);
  assert.equal((await other.startGuest()).status, 429);
  assert.equal((await other.start()).status, 201);
});

test("only the original signed-in presenter can write or end a signed-in room", async () => {
  const f = fixture();
  const room = await f.start();
  const { id, viewerToken } = room;
  for (const route of [create, update, end]) {
    const data = route === create ? { view } : route === update ? { view: moved, version: 1 } : { version: 1 };
    for (const auth of [{ token: null }, { token: viewerToken, claims: null },
      { claims: { ...alice, token_use: "id" } }, { claims: { token_use: "access", sub: "" } }]) {
      assert.equal((await f.send(route, { id, data, ...auth })).status, 401);
    }
    if (route !== create) {
      const other = await f.send(route, { id, data, claims: bob });
      assert.equal(other.status, 404);
      assert.equal(other.version, undefined);
    }
  }
  for (const token of [null, "incorrect", "x".repeat(43), "access-token"]) {
    assert.equal((await f.send(read, { id, token, query: { since: "1" } })).status, 404);
  }
  const other = await f.start();
  assert.equal((await f.poll({ id, viewerToken: other.viewerToken })).status, 404);
  assert.equal((await f.poll({ ...room, id: "owned#" + id })).status, 404);
  assert.deepEqual((await f.poll(room)).view, view);
});

test("stale writes conflict only for the owner and cannot revive an ended room", async () => {
  const f = fixture();
  const room = await f.start();
  const { id } = room;
  const write = (version, next) => f.send(update, { id, data: { version, view: next } });
  const [winner, stale] = await Promise.all([write(1, moved), write(1, view)]);
  assert.equal(winner.status, 200);
  assert.deepEqual(stale, { status: 409, error: "Presentation changed", version: 2 });
  assert.deepEqual(await f.send(end, { id, data: { version: 1 } }), stale);
  assert.deepEqual((await f.poll(room)).view, moved);
  assert.equal((await f.send(end, { id, data: { version: 2 } })).status, 204);
  assert.equal(f.rooms.size, 0);
  assert.equal((await f.poll(room, 2)).status, 404);
  assert.equal((await write(2, view)).status, 404);
  assert.equal(f.rooms.size, 0);
});

test("the two-hour deadline applies before asynchronous TTL cleanup, even after a recent update", async t => {
  let seconds = 1770000000;
  t.mock.method(Date, "now", () => seconds * 1000);
  const f = fixture();
  const { id, viewerToken, expiresAt } = await f.start();
  assert.equal(expiresAt, seconds + 7200);
  seconds += 7199;
  const write = version => f.send(update, { id, data: { view, version } });
  assert.equal((await write(1)).expiresAt, expiresAt);
  seconds++;
  assert.equal((await f.poll({ id, viewerToken }, 2)).status, 404);
  assert.equal((await write(2)).status, 404);
  assert.equal((await f.send(end, { id, data: { version: 2 } })).status, 404);
  assert.equal(f.rooms.size, 1);
});

test("only room starts count against IP and global quotas", async () => {
  const f = fixture();
  const room = await f.start();
  for (let i = 1; i <= 25; i++) {
    assert.equal((await f.send(update, { id: room.id, data: { view, version: i } })).status, 200);
    assert.equal((await f.poll(room, i + 1)).status, 204);
  }
  assert.deepEqual([...f.quotas.values()], [1, 1]);
  for (let i = 1; i < 20; i++) assert.equal((await f.start()).status, 201);
  assert.equal((await f.start()).status, 429);
  const other = fixture();
  other.quotas.set("global", 1000);
  assert.equal((await other.start()).status, 429);
});

test("reject invalid snapshots, private labels, local tracks and unsafe URLs", () => {
  const bed = view.tracks[1];
  for (const url of ["blob:https://files.org/1", "file:///secret", "/data.gz", "data:text/plain,x",
    "https://u:p@ex.org/f", "https://ex.org/f?sig=private", "https://ex.org/f#secret",
    "http://localhost/f", "https://lab.internal/f", "http://0x7f000001", "http://[::1]/",
    "http://169.254.169.254", "http://192.168.1.1", "http://10.4.5.6", "http://172.31.3.4"]) {
    assert.equal(isLiveUrl(url), false, url);
    assert.equal(isLiveTrack({ ...bed, indexUrl: url }), false);
  }
  assert.equal(isLiveTrack({ ...bed, url: "http://tracks.example.org/data" }), true);
  for (const extra of [{ files: [{}] }, { fileObj: {} }, { tracks: [bed] }, { options: { Authorization: "private" } },
    { options: { label: "#live=" + "b".repeat(32) + "." + "a".repeat(43) } },
    { options: { color: "url(https://example.org/x)" } }, { options: { opacity: { nested: true } } },
    { id: "local-id" }, { label: "Token https://data.example.org/file?t=private" }, { viewerToken: "private" }]) {
    assert.equal(isLiveView({ ...view, tracks: [{ ...bed, ...extra }] }), false);
  }
  for (const extra of [{ highlights: [{}] }, { highlights: [{ start: 0, end: 2, tag: "private" }] },
    { highlights: null }, { viewRegion: "" }, { customTracksPool: [] }, { ownerSub: "" }, { tracks: [null] }]) {
    assert.equal(isLiveView({ ...view, ...extra }), false);
  }
});

test("malformed requests, unexpected fields and large payloads fail without disclosing data", async () => {
  const f = fixture();
  const { id, viewerToken } = await f.start();
  assert.equal((await f.send(create, { headers: { origin: "https://elsewhere.example" } })).status, 403);
  assert.equal((await f.send(create, { headers: { origin, "content-type": "text/plain" } })).status, 415);
  for (const data of [null, { view, extra: true }, { view: { ...view, sessionId: "x" } }, { view: {} }]) {
    assert.equal((await f.send(create, { data })).status, 400);
  }
  assert.equal((await f.send(create, { body: "{" })).status, 400);
  assert.equal((await f.send(create, { data: { view }, isBase64Encoded: true })).status, 400);
  assert.equal((await f.send(create, { data: { view: { ...view, genomeId: "é".repeat(120 * 1024) } } })).status, 413);
  for (const version of [0, -1, 1.1, "1", undefined]) {
    assert.equal((await f.send(update, { id, data: { view, version } })).status, 400);
  }
  assert.equal((await f.send(end, { id, data: { version: 1, view } })).status, 400);
  for (const query of [{ since: "1,2" }, { since: "-1" }, { token: viewerToken }]) {
    assert.equal((await f.send(read, { id, token: viewerToken, query })).status, 400);
  }
  f.db.getItem = async () => { throw new Error(viewerToken); };
  assert.deepEqual(await f.poll({ id, viewerToken }), { status: 503, error: "Service unavailable" });
});
