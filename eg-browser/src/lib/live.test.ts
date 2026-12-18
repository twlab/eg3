import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { captureLiveLink, readRoom, startRoom, viewerLink, writeRoom } from "./liveApi";
import { liveTracks, liveView, navigationInput, type LiveView } from "./liveView";
import { Publisher } from "./livePublisher";

const api = "https://api.example.org";
const login = vi.hoisted(() => vi.fn().mockResolvedValue("owner-jwt"));
const account = vi.hoisted(() => vi.fn((): { sub: string } | null => ({ sub: "presenter" })));
vi.mock("./accountAuth", () => ({ accessToken: login, getAccount: account }));
vi.mock("./siteConfig", () => ({ siteConfig: { goLive: true, apiUrl: "https://api.example.org" } }));
vi.mock("wuepgg3-track", () => ({
  getGenomeConfig: () => ({
    navContext: { parse: () => ({ start: 99, end: 200 }) },
  }),
  DisplayedRegionModel: class {
    constructor(private ctx: unknown, private start: number, private end: number) {}
    currentRegionAsString() { return this.ctx && "chr1:" + this.start + "-" + this.end; }
  },
}));

const room = { owner: "presenter", id: "1".repeat(32), viewerToken: "A".repeat(43), version: 1, expiresAt: 2000000000 };
const view: LiveView = { genomeId: "hg38", viewRegion: "chr1:99-200", tracks: [], highlights: [] };
const moved: LiveView = { ...view, viewRegion: "chr2:100-200" };
const fetchMock = vi.fn();

beforeEach(() => {
  account.mockReturnValue({ sub: "presenter" });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("window", { location: new URL("https://browser.example/browser/?bundle=private"), history: { replaceState: vi.fn() } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fetchMock.mockReset();
});

it("publishes only approved sources and display fields, stripping local identifiers, files and highlight text", () => {
  const track = {
    id: "private", name: "DNA", type: "bigwig", url: "https://data.example.org/a.bw",
    options: { color: "#001122", authorization: "private" }, metadata: { lab: "private" },
  };
  const session = {
    ...view, id: "private", bundleId: "private", title: "private", customTracksPool: [track],
    tracks: [
      track, { ...track, fileObj: {} }, { ...track, files: [{}] },
      { ...track, url: track.url + "?access=private" }, { ...track, indexUrl: track.url + "?signed=private" },
      { ...track, tracks: [track] }, { ...track, url: "http://127.0.0.1/data" },
    ], highlights: [{ start: 15, end: 42, color: "#fff", tag: "private", display: true }],
  } as unknown as BrowserSession;
  const choices = liveTracks(session);
  expect(choices).toHaveLength(1);
  const approved = [choices[0].key];
  const snapshot = liveView(session, approved)!;
  expect(JSON.stringify(snapshot)).not.toContain("private");
  expect(snapshot.highlights).toEqual([{ start: 15, end: 42, color: "#fff", display: true }]);
  expect(snapshot.tracks[0]).toMatchObject({ id: 1, url: track.url, options: { color: "#001122" } });
  expect(liveView({ ...session, customGenome: true }, approved)).toBeNull();
  session.tracks[0].flip = true;
  expect(liveView(session, approved)?.tracks[0].flip).toBe(true);
  session.tracks[0].url = "https://other.example.org/private";
  expect(liveView(session, approved)?.tracks).toEqual([]);
});

it("round trips the visible coordinate without shifting a single chromosome or a cross-chromosome range", () => {
  expect(navigationInput(view.viewRegion)).toBe("chr1:100-200");
  expect(navigationInput("chr1:0-3")).toBe("chr1:1-3");
  expect(navigationInput("chr1:10-chr2:30")).toBe("chr1:10-chr2:30");
});

it("takes a viewer key out of the address bar and never restores a session query into the link", () => {
  expect(captureLiveLink()).toBeUndefined();
  const link = viewerLink(room);
  expect(link).toBe("https://browser.example/browser/#live=" + room.id + "." + room.viewerToken);
  window.location.hash = new URL(link).hash;
  expect(captureLiveLink()).toEqual({ id: room.id, viewerToken: room.viewerToken });
  expect(window.history.replaceState).toHaveBeenCalledWith(null, "", "/browser/");
  window.location.hash += ".bad";
  expect(captureLiveLink()).toBeNull();
});

it("polls with only the viewer key, recognizes no change and respects revocation", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ view, version: 1, expiresAt: room.expiresAt }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({}, { status: 404 }));
  expect((await readRoom(room))?.view).toEqual(view);
  expect(await readRoom(room, 1)).toBeNull();
  expect(fetchMock).toHaveBeenLastCalledWith(api + "/live/" + room.id + "?since=1", expect.objectContaining({
    method: "GET", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: { Authorization: "Bearer " + room.viewerToken },
  }));
  await expect(readRoom(room)).rejects.toMatchObject({ status: 404 });
  expect(login).not.toHaveBeenCalled();
});

it("retries ending an acknowledged-late revision with owner credentials only", async () => {
  fetchMock.mockResolvedValueOnce(Response.json(room))
    .mockResolvedValueOnce(Response.json({ version: 2 }, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const started = await startRoom(view, "presenter");
  await writeRoom(started);
  expect(fetchMock.mock.calls.map(([, req]) => req.method)).toEqual(["POST", "DELETE", "DELETE"]);
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ version: 2 });
  for (const [url, req] of fetchMock.mock.calls) {
    expect(req.headers.Authorization).toBe("Bearer owner-jwt");
    expect(url + req.body).not.toContain(room.viewerToken);
  }
});

it("a different sign-in cannot publish or mistake a non-owner 404 for a successful end", async () => {
  account.mockReturnValueOnce({ sub: "other" });
  await expect(writeRoom(room)).rejects.toMatchObject({ status: 403 });
  account.mockReturnValueOnce({ sub: "presenter" }).mockReturnValueOnce({ sub: "other" });
  await expect(writeRoom(room, moved)).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("coalesces a pan, waits for the in-flight revision and cancels pending work on End", async () => {
  vi.useFakeTimers();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const sender = new Publisher({ ...room }, view, vi.fn(), vi.fn());
  sender.offer(view);
  sender.offer({ ...view, viewRegion: "chr1:250-475" });
  sender.offer(moved);
  await vi.advanceTimersByTimeAsync(650);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ version: 1, view: moved });
  sender.offer(view);
  const ending = sender.end();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  finish(Response.json({ version: 2, expiresAt: room.expiresAt }));
  await ending;
  await vi.advanceTimersByTimeAsync(3000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ version: 2 });
});

it("never publishes a queued update after switching away from the presenting session", async () => {
  vi.useFakeTimers();
  const sender = new Publisher({ ...room }, view, vi.fn(), vi.fn());
  sender.offer(moved);
  sender.offer(null);
  await vi.advanceTimersByTimeAsync(2000);
  expect(fetchMock).not.toHaveBeenCalled();
  sender.stop();
});

const guest = { id: room.id, viewerToken: room.viewerToken, presenterToken: "B".repeat(43),
  version: 1, expiresAt: room.expiresAt };

it("lets a guest present and end in the original tab while sharing only a read-only link", async () => {
  account.mockReturnValue(null);
  fetchMock.mockResolvedValueOnce(Response.json(guest, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ version: 2, expiresAt: guest.expiresAt }))
    .mockResolvedValueOnce(Response.json({ view: moved, version: 2, expiresAt: guest.expiresAt }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const started = await startRoom(view, undefined);
  expect(JSON.stringify(started)).not.toContain(guest.presenterToken);
  expect(viewerLink(started)).toBe(viewerLink(room));
  await expect(writeRoom({ ...started }, moved)).rejects.toMatchObject({ status: 403 });
  await writeRoom(started, moved);
  expect((await readRoom(started))?.view).toEqual(moved);
  await writeRoom(started);
  expect(login).not.toHaveBeenCalled();
  const path = api + "/guest/live";
  expect(fetchMock.mock.calls.map(([url, req]) => [url, req.method, req.headers.Authorization])).toEqual([
    [path, "POST", undefined],
    [path + "/" + room.id, "PUT", "Bearer " + guest.presenterToken],
    [api + "/live/" + room.id, "GET", "Bearer " + guest.viewerToken],
    [path + "/" + room.id, "DELETE", "Bearer " + guest.presenterToken],
  ]);
  for (const [url, req] of fetchMock.mock.calls) {
    expect(req.credentials).toBe("omit");
    expect(url + req.body).not.toContain(guest.presenterToken);
    expect(url + req.body).not.toContain(guest.viewerToken);
  }
  expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ version: 2 });
});

it("pauses guest updates on sign-in and still permits ending with the same guest key", async () => {
  account.mockReturnValue(null);
  fetchMock.mockResolvedValueOnce(Response.json(guest))
    .mockResolvedValueOnce(Response.json({ version: 2 }, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const started = await startRoom(view, undefined);
  account.mockReturnValue({ sub: "new-account" });
  await expect(writeRoom(started, moved)).rejects.toMatchObject({ status: 403 });
  await writeRoom(started);
  expect(fetchMock.mock.calls.map(([, req]) => req.method)).toEqual(["POST", "DELETE", "DELETE"]);
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ version: 2 });
  expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe("Bearer " + guest.presenterToken);
  expect(login).not.toHaveBeenCalled();
});

it("rejects missing, malformed or reused presenter credentials", async () => {
  account.mockReturnValue(null);
  for (const presenterToken of [undefined, "", "short", guest.viewerToken, ".".repeat(43)]) {
    fetchMock.mockResolvedValueOnce(Response.json({ ...guest, presenterToken }));
    await expect(startRoom(view, undefined)).rejects.toThrow("Invalid presentation credentials");
  }
});

it("never starts a guest presentation as a fallback for expired or changed sign-in", async () => {
  await expect(startRoom(view, undefined)).rejects.toMatchObject({ status: 403 });
  fetchMock.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  await expect(startRoom(view, "presenter")).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(api + "/live");
});

it("distinguishes the guest daily limit from brief throttling", async () => {
  account.mockReturnValue(null);
  fetchMock.mockResolvedValueOnce(Response.json({ error: "Daily limit reached" }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({}, { status: 429 }));
  await expect(startRoom(view, undefined)).rejects.toThrow("midnight UTC");
  await expect(startRoom(view, undefined)).rejects.toThrow("Try again later");
});

const minute = 60000;

it("keeps a workshop at one locus until just before the four-hour deadline without republishing the view", async () => {
  vi.useFakeTimers();
  account.mockReturnValue(null);
  fetchMock.mockResolvedValueOnce(Response.json(guest, { status: 201 }))
    .mockImplementation(async () => Response.json({ version: 1, expiresAt: guest.expiresAt }));
  const started = await startRoom(view, undefined);
  const sender = new Publisher(started, view, vi.fn(), vi.fn());
  sender.offer(view);
  await vi.advanceTimersByTimeAsync(4 * 60 * minute - 1);
  expect(fetchMock).toHaveBeenCalledTimes(48);
  for (const [url, req] of fetchMock.mock.calls.slice(1)) {
    expect(url).toBe(api + "/guest/live/" + guest.id);
    expect(req.method).toBe("PUT");
    expect(req.headers.Authorization).toBe("Bearer " + guest.presenterToken);
    expect(JSON.parse(req.body)).toEqual({ version: 1 });
  }
  sender.stop();
  await vi.advanceTimersByTimeAsync(10 * minute);
  expect(fetchMock).toHaveBeenCalledTimes(48);
});

it("counts a view update as a check-in and never sends the private view on a timer", async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(async () => Response.json({ version: 2, expiresAt: room.expiresAt }));
  const sender = new Publisher({ ...room }, view, vi.fn(), vi.fn());
  await vi.advanceTimersByTimeAsync(4 * minute);
  sender.offer(moved);
  await vi.advanceTimersByTimeAsync(minute);
  sender.offer(null);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5 * minute);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ version: 2 });
  sender.stop();
});

it("queues a pan behind an in-flight check-in and cancels further check-ins on End", async () => {
  vi.useFakeTimers();
  let finish!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(Response.json({ version: 2, expiresAt: room.expiresAt }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const sender = new Publisher({ ...room }, view, vi.fn(), vi.fn());
  await vi.advanceTimersByTimeAsync(5 * minute);
  sender.offer(moved);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  finish(Response.json({ version: 1, expiresAt: room.expiresAt }));
  await vi.advanceTimersByTimeAsync(700);
  await sender.end();
  await vi.advanceTimersByTimeAsync(10 * minute);
  expect(fetchMock.mock.calls.map(([, req]) => [req.method, JSON.parse(req.body)])).toEqual([
    ["PUT", { version: 1 }], ["PUT", { version: 1, view: moved }], ["DELETE", { version: 2 }],
  ]);
});

it("retries a missed check-in without a view and stops on server expiry", async () => {
  vi.useFakeTimers();
  const expire = vi.fn(), report = vi.fn();
  fetchMock.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({}, { status: 404 }));
  const sender = new Publisher({ ...room }, view, report, expire);
  sender.offer(view);
  await vi.advanceTimersByTimeAsync(5 * minute);
  expect(report).toHaveBeenCalledWith("Reconnecting…");
  await vi.advanceTimersByTimeAsync(30000);
  expect(expire).toHaveBeenCalledOnce();
  sender.offer(moved);
  await vi.advanceTimersByTimeAsync(4 * 60 * minute);
  expect(fetchMock.mock.calls.map(([, req]) => JSON.parse(req.body))).toEqual([{ version: 1 }, { version: 1 }]);
});
