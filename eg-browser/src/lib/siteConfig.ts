// Standalone deployments read this once before React mounts. Embedded viewers
// keep the local defaults and never probe the embedding site's config.json.
const local = {
  sessionProvider: null as "firebase" | "api" | null,
  tinyUrl: false,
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

export function parseSiteConfig(config: unknown, firebaseAvailable: boolean) {
  if (!isObject(config) || !isObject(config.features)) return local;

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
  return {
    sessionProvider,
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
      ? parseSiteConfig(await response.json(), firebaseAvailable)
      : local;
  } catch {
    // Static servers may return index.html for missing files.
    siteConfig = local;
  }
}
