import { isBrowserView } from "../view.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const reply = (statusCode, body) => ({ statusCode, body: JSON.stringify(body) });

// Only accept the canonical URL ShareTab generates. Exact matching rules out
// alternate paths, credentials, fragments, extra parameters and other sites.
function isViewLink(url, origin, browserPath) {
  const prefix = `${origin}${browserPath}?blob=`;
  if (typeof url !== "string" || !url.startsWith(prefix)) return false;
  const target = new URL(url);
  if (target.protocol !== "https:" || target.origin !== origin || target.pathname !== browserPath) {
    return false;
  }

  // Buffer.from accepts non-base64 characters. Round-trip the custom alphabet
  // so that malformed padding and extra query data cannot be silently ignored.
  const blob = url.slice(prefix.length);
  const bytes = Buffer.from(
    blob.replaceAll(".", "+").replaceAll("_", "/").replaceAll("-", "="),
    "base64",
  );
  const canonical = bytes
    .toString("base64")
    .replaceAll("+", ".")
    .replaceAll("/", "_")
    .replaceAll("=", "-");
  if (canonical !== blob) return false;

  const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const view = JSON.parse(json, (key, value) => {
    if (value != null && /^(bundleId|sessionId|ownerToken|readToken|authorization)$/i.test(key)) {
      throw new Error("Private session data");
    }
    return value;
  });
  return isBrowserView(view) && view.id == null && view.customTracksPool == null;
}

// The API entry point checks the origin allowlist and request quota first.
export async function handleShortLink(
  event,
  { getToken, browserPath = "/browser/", fetchImpl = fetch },
) {
  const invalid = reply(400, { error: "Invalid browser view link" });
  if (event.isBase64Encoded || typeof event.body !== "string") return invalid;
  if (Buffer.byteLength(event.body) > MAX_BODY_BYTES)
    return reply(413, { error: "Link too large" });

  let url;
  try {
    const input = JSON.parse(event.body);
    if (
      Object.keys(input).length !== 1 ||
      !isViewLink(input.url, event.headers.origin, browserPath)
    ) {
      return invalid;
    }
    url = input.url;
  } catch {
    return invalid;
  }

  const unavailable = reply(503, { error: "Link shortening unavailable" });
  let token;
  try {
    token = (await getToken()).trim();
    if (!token || /\s/.test(token)) return unavailable;
  } catch {
    return unavailable;
  }

  const failed = reply(502, { error: "Link shortening failed" });
  try {
    const response = await fetchImpl("https://api.tinyurl.com/create", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url, domain: "tiny.one" }),
    });
    if (!response.ok || response.redirected) return failed;
    const shortUrl = (await response.json()).data?.tiny_url;
    if (
      typeof shortUrl !== "string" ||
      !/^https:\/\/(tiny\.one|tinyurl\.com)\/[A-Za-z0-9_-]+$/.test(shortUrl)
    ) {
      return failed;
    }
    return reply(200, { shortUrl });
  } catch {
    // Never log or return the upstream payload, token, URL or error text.
    return failed;
  }
}
