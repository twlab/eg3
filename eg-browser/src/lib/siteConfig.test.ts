import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSiteConfig, parseSiteConfig, siteConfig } from "./siteConfig";
import hubReducer, {
  removeSessionFromBundle,
  updateBundle,
} from "./redux/slices/hubSlice";
import { createShortLink } from "./shortLinks";
import {
  deleteBundleSession,
  onRetrieveSession,
  saveBundle,
} from "./sessionBundles";

const firebase = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  getDatabase: vi.fn(),
  ref: vi.fn((_db, path) => path),
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("firebase/app", () => firebase);
vi.mock("firebase/database", () => firebase);

const legacy = {
  sessionProvider: "firebase",
  features: { remoteSessions: true },
};
const proxy = {
  apiUrl: "https://api.example.org/v1/",
  features: { tinyUrl: true },
};
const local = {
  genomeCatalogUrl: null,
  legacyBundles: null,
  accounts: null,
  sessionProvider: null,
  tinyUrl: false,
  goLive: false,
  apiUrl: null,
};

async function configure(value: unknown) {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(value));
  vi.stubGlobal("fetch", fetch);
  await loadSiteConfig();
  return fetch;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("mirror configuration", () => {
  it("allows a standalone HTTPS genome catalog independently of services", () => {
    const genomeCatalogUrl = "https://example.org/genomes/index.json";
    expect(parseSiteConfig({ genomeCatalogUrl }, false)).toEqual({ ...local, genomeCatalogUrl });
    expect(parseSiteConfig({ ...proxy, genomeCatalogUrl }, false)).toMatchObject({
      genomeCatalogUrl, tinyUrl: true,
    });
    for (const url of [false, "/index.json", "http://example.org/index.json",
      "https://user@example.org/index.json", "https://example.org/hg38.json",
      genomeCatalogUrl + "?token=private", genomeCatalogUrl + "#fragment"]) {
      expect(parseSiteConfig({ genomeCatalogUrl: url }, false)).toEqual(local);
    }
  });

  it("enables a catalog, guest saves, email sign-in, Live and the old-link bridge together", () => {
    const accounts = {
      issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC123",
      domain: "https://eg3.auth.us-east-1.amazoncognito.com",
      clientId: "example123", google: false, persistSignIn: true,
    };
    const legacyBundles = { databaseUrl: "https://archive.firebaseio.com", readUntil: "2028-01-01" };
    const genomeCatalogUrl = "https://example.org/catalog/index.json";
    const config = {
      genomeCatalogUrl, accounts, legacyBundles,
      apiUrl: "https://api.example.org", sessionProvider: "api",
      features: { remoteSessions: true, accounts: true, goLive: true },
    };
    expect(parseSiteConfig(config, false)).toEqual({
      genomeCatalogUrl, accounts, legacyBundles, apiUrl: config.apiUrl,
      sessionProvider: "api", goLive: true, tinyUrl: false,
    });
    expect(parseSiteConfig({ ...config, genomeCatalogUrl: "bad URL" }, false)).toEqual({
      ...parseSiteConfig(config, false), genomeCatalogUrl: null,
    });
  });

  it("resolves a portable catalog against the mirror config, including localhost previews", () => {
    const input = { genomeCatalogUrl: "./genomes/index.json" };
    for (const host of ["http://127.0.0.1:5001", "https://mirror.example"]) {
      expect(parseSiteConfig(input, false, host + "/browser/config.json").genomeCatalogUrl)
        .toBe(host + "/browser/genomes/index.json");
    }
    expect(parseSiteConfig(input, true, "http://example.org/config.json")).toEqual(local);
    for (const genomeCatalogUrl of ["./../index.json", "//outside.org/index.json", "./g/index.json?x"]) {
      expect(parseSiteConfig({ genomeCatalogUrl }, false, "https://site.example/config.json")).toEqual(local);
    }
  });

  it("starts local even in a build with Firebase settings", async () => {
    vi.stubEnv("VITE_FIREBASE_KEY", "example");
    vi.stubEnv("VITE_FIREBASE_DATABASE", "https://example.firebaseio.com");
    const fetch = await configure({});
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${import.meta.env.BASE_URL}config.json`,
      expect.objectContaining({
        cache: "no-store",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(siteConfig).toEqual(local);
    expect(await onRetrieveSession("old-id")).toBeNull();
    await expect(saveBundle("old-id", {})).rejects.toThrow("disabled");
    await expect(deleteBundleSession("old-id", "session")).rejects.toThrow(
      "disabled",
    );
    await expect(createShortLink("https://example.org")).rejects.toThrow(
      "disabled",
    );
    expect(firebase.initializeApp).not.toHaveBeenCalled();
    expect(firebase.get).not.toHaveBeenCalled();
    expect(firebase.set).not.toHaveBeenCalled();
    expect(firebase.remove).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to local after 404s, HTML, malformed JSON and timeouts", async () => {
    for (const failure of [
      new Response("missing", { status: 404 }),
      new Response("<html>index</html>"),
      new Response("{"),
      new DOMException("timeout", "TimeoutError"),
    ]) {
      const fetch = await configure(proxy);
      if (failure instanceof Response) fetch.mockResolvedValueOnce(failure);
      else fetch.mockRejectedValueOnce(failure);
      await loadSiteConfig();
      expect(siteConfig).toEqual(local);
    }
  });

  it("requires explicit opt-in and a usable provider", () => {
    for (const value of [
      null,
      [],
      "enabled",
      { features: null },
      {
        sessionProvider: "firebase",
        features: { remoteSessions: "true", tinyUrl: 1 },
      },
    ]) {
      expect(parseSiteConfig(value, true)).toEqual(local);
    }
    expect(parseSiteConfig(legacy, false)).toEqual(local);
    expect(
      parseSiteConfig(
        {
          apiUrl: proxy.apiUrl,
          features: { remoteSessions: true, goLive: true, tinyUrl: false },
        },
        true,
      ),
    ).toEqual({
      ...local,
      sessionProvider: "api",
      goLive: true,
      apiUrl: "https://api.example.org/v1",
    });
    for (const provider of ["unknown", "firebase", null]) {
      expect(
        parseSiteConfig(
          { ...legacy, sessionProvider: provider, apiUrl: proxy.apiUrl },
          false,
        ).sessionProvider,
      ).toBeNull();
    }
    expect(parseSiteConfig({ features: legacy.features }, true)).toEqual(local);
    for (const apiUrl of [
      undefined,
      "/api",
      "http://api.example.org",
      "https://user@example.org",
      "https://api.example.org?key=public",
      "https://api.example.org/#fragment",
    ]) {
      expect(parseSiteConfig({ ...proxy, apiUrl }, true)).toEqual(local);
    }
  });

  it("offers Go Live without accounts only on an explicitly enabled API mirror", () => {
    const features = { remoteSessions: true, accounts: false, goLive: true };
    const cfg = { apiUrl: proxy.apiUrl, features };
    expect(parseSiteConfig(cfg, false)).toMatchObject({ goLive: true, accounts: null });
    expect(parseSiteConfig({ ...cfg, sessionProvider: "firebase" }, true).goLive).toBe(false);
    expect(parseSiteConfig({ features }, false).goLive).toBe(false);
    expect(parseSiteConfig({ ...cfg, features: { ...features, goLive: "true" } }, false).goLive).toBe(false);
    expect(parseSiteConfig({ ...cfg, features: { ...features, remoteSessions: false } }, false).goLive).toBe(false);
  });

  it("enables accounts only on an opted-in API mirror with a matching Cognito domain", () => {
    const accounts = {
      issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC123",
      domain: "https://eg3.auth.us-east-1.amazoncognito.com",
      clientId: "example123",
      google: true,
    };
    const config = {
      accounts,
      apiUrl: proxy.apiUrl,
      features: { remoteSessions: true, accounts: true },
    };
    expect(parseSiteConfig(config, false).accounts).toEqual(accounts);
    expect(parseSiteConfig(config, false).goLive).toBe(false);
    const enabled = { ...config, features: { ...config.features, goLive: true } };
    expect(parseSiteConfig(enabled, false).goLive).toBe(true);
    expect(parseSiteConfig({ ...enabled, accounts: {} }, false)).toMatchObject({ accounts: null, goLive: true });
    expect(
      parseSiteConfig({ ...config, features: { remoteSessions: true } }, true)
        .accounts,
    ).toBeNull();
    expect(
      parseSiteConfig({ ...config, sessionProvider: "firebase" }, true)
        .accounts,
    ).toBeNull();
    for (const invalid of [
      { domain: accounts.domain + ".example" },
      { domain: accounts.domain.replace("us-east-1", "us-west-2") },
      { issuer: accounts.issuer + "/redirect" },
      { clientId: "" },
    ]) {
      const site = parseSiteConfig(
        { ...config, accounts: { ...accounts, ...invalid } },
        false,
      );
      expect(site.accounts).toBeNull();
      expect(site.sessionProvider).toBe("api");
    }
  });

  it("reads old bundles without writing migrations back to Firebase", async () => {
    vi.stubEnv("VITE_FIREBASE_KEY", "example");
    vi.stubEnv("VITE_FIREBASE_DATABASE", "https://example.firebaseio.com");
    // An operator can stage the read deadline without cutting off saves
    // before the site explicitly switches its session provider to the API.
    await configure({
      ...legacy,
      legacyBundles: { databaseUrl: "https://archive.firebaseio.com", readUntil: "2020-01-01" },
    });
    expect(siteConfig.sessionProvider).toBe("firebase");
    expect(siteConfig.legacyBundles).toBeNull();
    expect(firebase.initializeApp).not.toHaveBeenCalled();
    firebase.get.mockResolvedValueOnce({
      val: () => ({ sessionsInBundle: {
        s: { state: { name: "hg38", pangenome: {
          graph: "example-1", assembly: "hg38", position: "chr6:31502001-31505200",
          lanes: ["HG00438#1"], mode: "tube",
        } } },
        inactive: { state: { name: "mm10", regionSets: [{ genomeName: "mm10", name: "Saved" }] } },
        active: { state: { name: "hg38", regionSets: [{ name: "Peaks" }], regionSetViewIndex: 0 } },
        other: { state: { name: "hg38", regionSets: [{ name: "A" }, { name: "B" }], regionSetViewIndex: 1 } },
      } }),
    });
    const bundle = await onRetrieveSession("bundle-1");
    expect(firebase.get).toHaveBeenCalledWith("sessions/bundle-1");
    expect(bundle.sessionsInBundle.s.state.genomeName).toBe("hg38");
    expect(bundle.sessionsInBundle.s.state.pangenome.layers).toEqual([]);
    expect(bundle.sessionsInBundle.inactive.state.regionSets).toEqual([{ genomeName: "mm10", name: "Saved" }]);
    expect(bundle.sessionsInBundle.inactive.state.regionSetView).toBeNull();
    expect(bundle.sessionsInBundle.inactive.state.viewInterval).toBeNull();
    expect(bundle.sessionsInBundle.active.state.regionSetView.name).toBe("Peaks");
    expect(bundle.sessionsInBundle.other.state.regionSetView.name).toBe("B");
    expect(firebase.set).not.toHaveBeenCalled();
    await expect(saveBundle("a/b", {})).rejects.toThrow("Invalid");
    await expect(deleteBundleSession("a", "/")).rejects.toThrow("Invalid");
    await saveBundle("bundle-1", bundle);
    await deleteBundleSession("bundle-1", "s");
    expect(firebase.set).toHaveBeenCalledExactlyOnceWith(
      "sessions/bundle-1",
      bundle,
    );
    expect(firebase.remove).toHaveBeenCalledExactlyOnceWith(
      "sessions/bundle-1/sessionsInBundle/s",
    );
  });
});

it("ignores a late delete from a previous bundle and keeps other sessions", () => {
  const initial = hubReducer(
    undefined,
    updateBundle({
      bundleId: "active",
      currentId: "s",
      sessionsInBundle: { s: {}, other: {} },
    }),
  );
  const late = hubReducer(
    initial,
    removeSessionFromBundle({ bundleId: "previous", sessionId: "s" }),
  );
  expect(late).toBe(initial);
  const next = hubReducer(
    late,
    removeSessionFromBundle({ bundleId: "active", sessionId: "s" }),
  );
  expect(next.bundle).toEqual({
    bundleId: "active",
    currentId: null,
    sessionsInBundle: { other: {} },
  });
});

describe("TinyURL proxy", () => {
  it("only sends the full link on demand, without credentials", async () => {
    const fetch = await configure(proxy);
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = "https://mirror.example/browser/?blob=example";
    const shortUrl = "https://tiny.one/example";
    fetch.mockResolvedValueOnce(Response.json({ shortUrl }));
    expect(await createShortLink(url)).toBe(shortUrl);
    expect(fetch).toHaveBeenLastCalledWith(
      "https://api.example.org/v1/short-links",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: expect.any(AbortSignal),
      },
    );
  });

  it("rejects errors and unrelated destinations", async () => {
    const fetch = await configure(proxy);
    for (const response of [
      new Response(null, { status: 503 }),
      Response.json({ shortUrl: "http://tinyurl.com/x" }),
      Response.json({ shortUrl: "https://tinyurl.com/?blob=unshortened" }),
      Response.json({ shortUrl: "https://tiny.one/" + "x".repeat(3000) }),
      Response.json({ shortUrl: "https://tiny.one.example/x" }),
      Response.json({ shortUrl: "https://other.example@tiny.one/x" }),
    ]) {
      fetch.mockResolvedValueOnce(response);
      await expect(
        createShortLink("https://mirror.example/"),
      ).rejects.toThrow();
    }
  });
});
