interface AccountConfig {
  issuer: string;
  domain: string;
  clientId: string;
  google: boolean;
  persistSignIn?: boolean;
}

interface LegacyBundles {
  databaseUrl: string;
  readUntil: string;
}

// Standalone deployments read this once before React mounts. Embedded viewers
// keep the local defaults and never probe the embedding site's config.json.
const local = {
  genomeCatalogUrl: null as string | null,
  legacyBundles: null as LegacyBundles | null,
  sessionProvider: null as "firebase" | "api" | null,
  tinyUrl: false,
  goLive: false,
  accounts: null as AccountConfig | null,
  apiUrl: null as string | null,
};

export let siteConfig = local;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function apiBase(value: unknown): string | null {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || /[?#]/.test(value)) return null;
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

// Only accept the public Cognito endpoints produced by our SAM stack. A
// malformed sign-in configuration must leave the guest service usable.
function accountConfig(input: unknown): AccountConfig | null {
  if (!isObject(input)) return null;
  const { issuer, domain, clientId } = input;
  if (
    typeof issuer !== "string" ||
    typeof domain !== "string" ||
    typeof clientId !== "string" ||
    !/^[a-z0-9]{1,128}$/.test(clientId)
  )
    return null;
  const region =
    /^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\/\1_[a-zA-Z0-9]+$/.exec(
      issuer,
    )?.[1];
  if (
    !region ||
    !/^https:\/\/[a-z0-9-]+\.auth\.[a-z0-9-]+\.amazoncognito\.com$/.test(
      domain,
    ) ||
    !domain.endsWith(".auth." + region + ".amazoncognito.com")
  )
    return null;
  return {
    issuer, domain, clientId, google: input.google === true,
    ...(input.persistSignIn === true ? { persistSignIn: true } : {}),
  };
}

// Restrict public, credential-free reads to the configured Realtime Database.
// The first day without legacy access is an explicit site-wide UTC date.
function legacyConfig(value: unknown): LegacyBundles | null {
  if (!isObject(value)) return null;
  const { databaseUrl, readUntil } = value;
  if (typeof databaseUrl !== "string" ||
      !/^https:\/\/[a-z0-9-]+\.(?:firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\/?$/.test(databaseUrl) ||
      typeof readUntil !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(readUntil)) return null;
  const date = new Date(readUntil);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== readUntil) return null;
  return { databaseUrl: databaseUrl.replace(/\/$/, ""), readUntil };
}

// A portable mirror can keep the catalog next to config.json. Relative
// paths are resolved against that response, never a session or hub URL.
function catalogUrl(value: unknown, configUrl?: string) {
  if (typeof value !== "string") return null;
  if (configUrl && /^\.\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*index\.json$/.test(value)) {
    const url = new URL(value, configUrl);
    if (url.protocol === "https:" || (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) return url.href;
    return null;
  }
  const absolute = apiBase(value);
  return absolute?.endsWith("/index.json") ? absolute : null;
}

export function parseSiteConfig(config: unknown, firebaseAvailable: boolean, configUrl?: string) {
  if (!isObject(config)) return local;
  const genomeCatalogUrl = catalogUrl(config.genomeCatalogUrl, configUrl);
  if (!isObject(config.features)) return { ...local, genomeCatalogUrl };

  const apiUrl = apiBase(config.apiUrl);
  // Each deployment selects a single provider. An unavailable provider must
  // never fall back to a different service compiled into this build.
  let sessionProvider: typeof local.sessionProvider = null;
  if (config.features.remoteSessions === true) {
    if (config.sessionProvider === "firebase" && firebaseAvailable) {
      sessionProvider = "firebase";
    } else if (
      apiUrl &&
      (config.sessionProvider === undefined || config.sessionProvider === "api")
    ) {
      sessionProvider = "api";
    }
  }
  const accounts = sessionProvider === "api" && config.features.accounts === true
    ? accountConfig(config.accounts)
    : null;
  return {
    genomeCatalogUrl,
    sessionProvider,
    legacyBundles: sessionProvider === "api" ? legacyConfig(config.legacyBundles) : null,
    accounts,
    goLive: sessionProvider === "api" && config.features.goLive === true,
    tinyUrl: config.features.tinyUrl === true && apiUrl !== null,
    apiUrl,
  };
}

export async function loadSiteConfig() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}config.json`, {
      cache: "no-store",
      mode: "same-origin",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(3000),
    });
    const firebaseAvailable = Boolean(
      import.meta.env.VITE_FIREBASE_KEY?.trim() &&
        apiBase(import.meta.env.VITE_FIREBASE_DATABASE),
    );
    siteConfig = response.ok
      ? parseSiteConfig(await response.json(), firebaseAvailable, response.url)
      : local;
  } catch {
    // Static servers may return index.html for missing files.
    siteConfig = local;
  }
}
