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
const [create, read, update, end, guestCreate, guestUpdate, guestEnd, collaboration] = liveRoutes;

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
      `${field} = :owner AND attribute_not_exists(${other}) AND #v = :version AND expiresAt > :now` +
      " AND (attribute_not_exists(idleExpiresAt) OR idleExpiresAt > :now)" +
      (values[":snapshot"] ? " AND attribute_not_exists(#roster)" : ""));
    assert.equal(input.ExpressionAttributeNames["#v"], "version");
    const now = Number(values[":now"].N);
    if (!item || item[other] || (item.roster && values[":snapshot"]) || item[field]?.S !== values[":owner"].S ||
        item.version.N !== values[":version"].N ||
        Number(item.expiresAt.N) <= now ||
        (item.idleExpiresAt && Number(item.idleExpiresAt.N) <= now)) fail(item);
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
      if (values[":host"]) {
        const item = rooms.get(input.Key.pk.S);
        assert.equal(input.ExpressionAttributeNames["#roster"], "roster");
        assert.equal(input.ConditionExpression,
          "presenterSub = :host AND #roster = :members AND expiresAt > :now AND idleExpiresAt > :now" +
          (values[":snapshot"] ? " AND #v = :version" : ""));
        const now = Number(values[":now"].N);
        if (!item || item.presenterSub?.S !== values[":host"].S ||
            item.roster?.S !== values[":members"].S ||
            Number(item.expiresAt.N) <= now || Number(item.idleExpiresAt.N) <= now ||
            (values[":version"] && item.version.N !== values[":version"].N)) fail(item);
        if (values[":membersNext"]) {
          assert.equal(input.UpdateExpression, "SET #roster = :membersNext");
          item.roster = values[":membersNext"];
        } else {
          assert.equal(input.UpdateExpression, "SET #v = :next, #data = :snapshot" +
            (values[":track"] ? ", nextTrackId = :track" : "") +
            (values[":idle"] ? ", idleExpiresAt = :idle" : ""));
          assert.equal(input.ExpressionAttributeNames["#v"], "version");
          assert.equal(input.ExpressionAttributeNames["#data"], "snapshot");
          item.version = values[":next"];
          item.snapshot = values[":snapshot"];
          if (values[":track"]) item.nextTrackId = values[":track"];
          if (values[":idle"]) item.idleExpiresAt = values[":idle"];
        }
        return { Attributes: structuredClone(item) };
      }
      const item = check(input);
      assert.equal(input.ReturnValues, "ALL_NEW");
      assert.equal(Number(values[":idle"].N), Number(values[":now"].N) + 1800);
      if (values[":snapshot"]) {
        assert.equal(input.UpdateExpression, "SET idleExpiresAt = :idle, #data = :snapshot, #v = :next");
        assert.equal(input.ExpressionAttributeNames["#data"], "snapshot");
        item.snapshot = values[":snapshot"];
        item.version = values[":next"];
      } else {
        assert.equal(input.UpdateExpression, "SET idleExpiresAt = :idle");
        assert.equal(input.ExpressionAttributeNames["#data"], undefined);
        assert.equal(values[":next"], undefined);
      }
      item.idleExpiresAt = values[":idle"];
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

test("guest starts have separate daily limits that leave active rooms usable", async () => {
  const f = fixture();
  const room = await f.startGuest();
  const { id, presenterToken: token } = room;
  for (let i = 1; i < 10; i++) assert.equal((await f.startGuest()).status, 201);
  assert.equal((await f.startGuest()).status, 429);
  assert.equal((await f.start()).status, 201);
  assert.deepEqual([...f.quotas.values()], [1, 1]);
  assert.equal((await f.guest(guestUpdate, { id, token, data: { version: 1 } })).status, 200);
  assert.equal((await f.guest(guestUpdate, { id, token, data: { view: moved, version: 1 } })).status, 200);
  assert.deepEqual((await f.poll(room)).view, moved);
  assert.deepEqual([...f.guestQuotas.values()], [10, 10]);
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

async function presentation(f, guest) {
  const room = guest ? await f.startGuest() : await f.start();
  const { id, presenterToken: token } = room;
  const put = data => guest ? f.guest(guestUpdate, { id, token, data }) : f.send(update, { id, data });
  const close = data => guest ? f.guest(guestEnd, { id, token, data }) : f.send(end, { id, data });
  return { room, item: f.rooms.get("live#" + id), put, close };
}

for (const guest of [false, true]) {
  const mode = guest ? "guest" : "signed-in";
  test(`${mode} rooms expire after 30 minutes without a valid presenter write`, async t => {
    let seconds = 1770000000;
    t.mock.method(Date, "now", () => seconds * 1000);
    const f = fixture();
    const { room, item, put, close } = await presentation(f, guest);
    const { id, expiresAt, viewerToken } = room;
    assert.equal(Number(item.idleExpiresAt.N), seconds + 1800);
    const original = item.snapshot;
    seconds += 1799;
    assert.deepEqual(await put({ version: 1 }), { status: 200, version: 1, expiresAt });
    assert.equal(item.snapshot, original);
    assert.equal(Number(item.idleExpiresAt.N), seconds + 1800);
    assert.equal((await f.poll(room, 1)).status, 204);

    seconds += 1799;
    assert.deepEqual(await put({ version: 1, view: moved }), { status: 200, version: 2, expiresAt });
    const idle = seconds + 1800;
    assert.equal(Number(item.idleExpiresAt.N), idle);
    seconds = idle - 1;
    assert.deepEqual(await f.poll(room), { status: 200, version: 2, expiresAt, view: moved });
    assert.equal((await f.poll(room, 2)).status, 204);
    const denied = { status: 404, error: "Presentation not found" };
    const data = { version: 2 };
    assert.deepEqual(await f.guest(guestUpdate, { id, token: viewerToken, data }), denied);
    assert.deepEqual(await f.send(update, { id, claims: bob, data }), denied);
    assert.deepEqual(await put({ version: 1 }), { status: 409, error: "Presentation changed", version: 2 });
    for (const invalid of [{}, { version: 0 }, { ...data, view: null }, { ...data, extra: true }]) {
      assert.equal((await put(invalid)).status, 400);
    }
    assert.equal(Number(item.idleExpiresAt.N), idle);
    seconds = idle;
    assert.deepEqual(await f.poll(room, 2), denied);
    assert.deepEqual(await put({ version: 1 }), denied);
    assert.deepEqual(await put(data), denied);
    assert.deepEqual(await put({ ...data, view }), denied);
    assert.deepEqual(await close(data), denied);
    assert.equal(Number(item.idleExpiresAt.N), idle);
  });

  test(`${mode} check-ins keep a workshop live until the four-hour deadline`, async t => {
    const start = 1770000000;
    let seconds = start;
    t.mock.method(Date, "now", () => seconds * 1000);
    const f = fixture();
    const { room, put, close } = await presentation(f, guest);
    const expiresAt = start + 4 * 3600;
    assert.equal(room.expiresAt, expiresAt);
    for (seconds += 300; seconds < expiresAt; seconds += 300) {
      assert.deepEqual(await put({ version: 1 }), { status: 200, version: 1, expiresAt });
      if (seconds === expiresAt - 300) {
        assert.deepEqual(await f.poll(room), { status: 200, version: 1, expiresAt, view });
      }
    }
    seconds = expiresAt - 1;
    assert.deepEqual(await put({ version: 1, view: moved }), { status: 200, version: 2, expiresAt });
    assert.equal((await f.poll(room, 2)).status, 204);
    assert.deepEqual([...(guest ? f.guestQuotas : f.quotas).values()], [1, 1]);
    seconds = expiresAt;
    assert.equal((await f.poll(room)).status, 404);
    assert.equal((await put({ version: 2 })).status, 404);
    assert.equal((await put({ version: 2, view })).status, 404);
    assert.equal((await close({ version: 2 })).status, 404);
  });
}

test("an existing room without an idle deadline honors its original expiry", async t => {
  let seconds = 1770000000;
  t.mock.method(Date, "now", () => seconds * 1000);
  const f = fixture();
  const { room, item, put } = await presentation(f, false);
  const expiresAt = seconds + 7200;
  item.expiresAt.N = String(expiresAt);
  delete item.idleExpiresAt;
  seconds += 7199;
  assert.deepEqual(await f.poll(room), { status: 200, version: 1, expiresAt, view });
  assert.deepEqual(await put({ version: 1 }), { status: 200, version: 1, expiresAt });
  seconds++;
  assert.equal((await f.poll(room)).status, 404);
  assert.equal((await put({ version: 1 })).status, 404);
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

async function workshop() {
  const f = fixture();
  const room = await f.send(create, { data: { view, collaboration: true } });
  assert.equal(room.status, 201);
  const call = (claims, data) => f.send(collaboration, { id: room.id, claims, data });
  const host = data => call(alice, data);
  const editor = data => call(bob, data);
  const request = { action: "request", name: "Colleague", viewerToken: room.viewerToken };
  async function admit() {
    const { self } = await editor(request);
    assert.equal((await host({ action: "approve", id: self.id })).status, 200);
    return self.id;
  }
  return { ...f, call, host, editor, request, admit, room };
}

test("collaboration is opt-in for signed-in presenters and requires stable track IDs", async () => {
  const f = fixture();
  const data = { view, collaboration: true };
  assert.equal((await f.guest(guestCreate, { data })).status, 400);
  assert.equal((await f.send(create, { data, claims: null })).status, 401);
  for (const id of [0, 2, -1, "1", undefined, Number.MAX_SAFE_INTEGER]) {
    const tracks = [{ ...view.tracks[0], id }, view.tracks[1]];
    assert.equal((await f.send(create, { data: { ...data, view: { ...view, tracks } } })).status, 400);
  }
  for (const { id } of [await f.start(), await f.startGuest()]) {
    assert.equal((await f.send(collaboration, { id, data: { action: "status" } })).status, 404);
  }
  const c = await workshop();
  const { id, viewerToken } = c.room;
  for (const auth of [{ token: null }, { token: viewerToken, claims: null }, { claims: { ...alice, token_use: "id" } }]) {
    assert.equal((await c.send(collaboration, { id, data: c.request, ...auth })).status, 401);
  }
  assert.equal((await c.send(collaboration, { id, data: c.request, query: { token: viewerToken } })).status, 400);
  assert.equal((await c.send(update, { id, data: { version: 1, view: moved } })).status, 400);
  assert.deepEqual((await c.poll(c.room)).view, view);
});

test("only the host sees the roster and authorizes a pending request, separate from public viewing", async () => {
  const { room, host, editor, call, request, poll, quotas } = await workshop();
  const meta = { version: 1, expiresAt: room.expiresAt, status: 200 };
  const status = { action: "status" };
  assert.equal((await editor(status)).status, 403);
  assert.equal((await editor({ ...request, viewerToken: "x".repeat(43) })).status, 403);
  for (const name of [" ", "a".repeat(41), "first@example.com", "one\ntwo", "https://example.org", "<Name>"]) {
    assert.equal((await editor({ ...request, name })).status, 400);
  }
  const [asked, again] = await Promise.all([editor(request), editor(request)]);
  const { id } = asked.self;
  assert.match(id, /^[a-f0-9]{8}$/);
  const pending = { name: request.name, role: "pending", id };
  assert.deepEqual(asked, { ...meta, role: "pending", self: pending });
  assert.deepEqual(asked, again);
  assert.deepEqual(await editor(status), asked);
  assert.deepEqual(await host({ ...status, since: 1 }), { ...meta, role: "host", participants: [pending] });
  assert.deepEqual(await poll(room), { ...meta, view, collaboration: true });
  assert.equal((await poll(room, 1)).status, 204);
  const approve = { action: "approve", id };
  const remove = { action: "remove", id };
  const navigate = { action: "navigate", version: 1, viewRegion: moved.viewRegion };
  assert.equal((await editor({ action: "delete", id: 2, version: 1 })).status, 403);
  assert.equal((await editor(approve)).status, 403);
  const accepted = { ...pending, role: "editor" };
  assert.deepEqual(await host(approve), { ...meta, view, role: "host", participants: [accepted] });
  assert.deepEqual(await editor(status), { ...meta, view, role: "editor", self: accepted });
  assert.deepEqual(await editor({ ...status, since: 1 }), { ...meta, role: "editor", self: accepted });
  for (const command of [approve, remove, navigate]) assert.equal((await editor(command)).status, 403);
  assert.equal((await call({ ...bob, sub: "unrelated" }, status)).status, 403);
  assert.deepEqual((await host(remove)).participants, []);
  assert.equal((await editor(status)).status, 403);
  const retry = await editor(request);
  assert.equal(retry.role, "pending");
  assert.notEqual(retry.self.id, id);
  assert.equal((await host(approve)).status, 400);
  assert.deepEqual(await editor({ action: "leave" }), { ...meta, role: "viewer" });
  assert.deepEqual((await host(status)).participants, []);
  assert.deepEqual([...quotas.values()], [1, 1]);
});

test("the bounded roster admits new requests after denial or departure", async () => {
  const { host, call, request } = await workshop();
  const who = i => ({ ...bob, sub: String(i) });
  for (let i = 1; i <= 12; i++) assert.equal((await call(who(i), request)).role, "pending");
  assert.equal((await call(who(13), request)).status, 429);
  const { self } = await call(who(1), request);
  assert.equal((await host({ action: "remove", id: self.id })).participants.length, 11);
  assert.equal((await call(who(1), { action: "status" })).status, 403);
  assert.equal((await call(who(13), request)).role, "pending");
});

const addition = { name: "Signal", url: "https://data.example.org/signal.bw", type: "bigwig" };

test("approved track operations and host navigation preserve other edits and never recycle IDs", async () => {
  const { editor, host, admit, poll, room } = await workshop();
  await admit();
  const result = await editor({ action: "add", version: 1, track: addition });
  assert.deepEqual(result.view.tracks, [...view.tracks, { ...addition, id: 3 }]);
  const changes = { label: "Signal A", height: 45, color: "#2266ff", flip: true, displayMode: "heatmap" };
  const { view: modified } = await editor({ action: "settings", id: 3, changes, version: 2 });
  assert.deepEqual(modified.tracks[2], {
    ...addition, id: 3, label: "Signal A", flip: true,
    options: { label: "Signal A", height: 45, color: "#2266ff", displayMode: "heatmap" },
  });
  const navigate = { action: "navigate", viewRegion: moved.viewRegion, version: 3 };
  const remove = { action: "delete", id: 3, version: 3 };
  const [position, conflict] = await Promise.all([host(navigate), editor(remove)]);
  assert.equal(position.version, 4);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.version, 4);
  const sorted = await editor({ action: "move", id: 3, before: 2, version: 4 });
  assert.deepEqual(sorted.view.tracks.map(t => t.id), [1, 3, 2]);
  const original = await editor({ action: "move", id: 3, before: null, version: 5 });
  assert.deepEqual(original.view, { ...modified, viewRegion: moved.viewRegion });
  assert.deepEqual((await editor({ ...remove, version: 6 })).view, moved);
  const added = await host({ action: "add", version: 7, track: addition });
  assert.deepEqual(added.view.tracks[2], { ...addition, id: 4 });
  assert.deepEqual((await poll(room)).view, added.view);
  assert.equal((await editor({ ...remove, version: 8 })).status, 400);
});

test("rejects unsupported settings, access fields, source replacements and unsafe URLs", async () => {
  const { editor, admit, host, room, poll } = await workshop();
  await admit();
  for (const fields of [
    { url: "http://public.example/a.bw" }, { url: "https://localhost/x" },
    { url: "https://169.254.169.254/x" }, { url: addition.url + "?private=yes" },
    { url: "file:///secret" }, { indexUrl: "https://user:pass@example.org/index" },
    { name: undefined }, { type: "other" }, { id: 3 }, { metadata: {} }, { options: { yMax: 500 } },
  ]) {
    assert.equal((await editor({ action: "add", version: 1, track: { ...addition, ...fields } })).status, 400);
  }
  for (const changes of [
    {}, { label: "" }, { flip: 1 }, { color: "url(https://example.org)" }, { height: -4 }, { height: 1001 },
    { height: 0.1 }, { displayMode: "heatmap" }, { url: addition.url }, { id: 101 }, { viewerToken: "key" },
    JSON.parse('{"__proto__":{"flip":true}}'),
  ]) {
    assert.equal((await editor({ action: "settings", id: 2, version: 1, changes })).status, 400);
  }
  for (const data of [
    { action: "navigate", viewRegion: "", version: 1 },
    { action: "delete", id: 1 }, { action: "delete", id: 1, role: "host", version: 1 },
    { action: "move", id: 1, before: 1, version: 1 }, { action: "status", since: -1 },
  ]) assert.equal((await host(data)).status, 400);
  assert.deepEqual((await poll(room)).view, view);
});

test("a concurrent revocation wins against an edit authorized against an older roster", async () => {
  const { admit, editor, host, room, db, poll } = await workshop();
  const id = await admit();
  const original = db.updateItem;
  db.updateItem = async input => {
    db.updateItem = original;
    assert.equal((await host({ action: "remove", id })).status, 200);
    return original(input);
  };
  assert.equal((await editor({ action: "delete", version: 1, id: 2 })).status, 403);
  assert.deepEqual((await poll(room)).view, view);
});

test("only host updates renew the idle deadline and ending permanently invalidates editor access", async t => {
  let seconds = 1770000000;
  t.mock.method(Date, "now", () => seconds * 1000);
  const { admit, host, editor, room, send } = await workshop();
  await admit();
  seconds += 1799;
  assert.equal((await host({ action: "navigate", viewRegion: moved.viewRegion, version: 1 })).version, 2);
  seconds += 1799;
  assert.equal((await editor({ action: "delete", id: 1, version: 2 })).version, 3);
  assert.equal((await send(end, { id: room.id, claims: bob, data: { version: 3 } })).status, 404);
  assert.equal((await send(update, { id: room.id, claims: bob, data: { version: 3 } })).status, 404);
  seconds++;
  assert.equal((await host({ action: "status" })).status, 404);
  assert.equal((await editor({ action: "delete", id: 2, version: 3 })).status, 404);

  const active = await workshop();
  await active.admit();
  const id = active.room.id;
  assert.equal((await active.send(update, { id, data: { version: 1 } })).status, 200);
  assert.equal((await active.send(end, { id, data: { version: 1 } })).status, 204);
  assert.equal((await active.editor({ action: "status" })).status, 404);
  assert.equal((await active.editor({ action: "delete", id: 1, version: 1 })).status, 404);
});
