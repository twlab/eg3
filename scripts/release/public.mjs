import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

const metadata = ["config.json", "index.html", "version.json"];
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function site(host) {
  if (!["epigenomegateway.org", "epigenomegateway.wustl.edu"].includes(host)) {
    throw new Error("Unknown public browser host");
  }
  return `https://${host}/browser/`;
}

// Use the exact URLs seen by visitors. Allow for transient errors and stale CDN
// responses, but never forward credentials or follow redirects to another site.
async function read(url, fetcher, expected) {
  let reason;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await wait(attempt * 500);
    try {
      const response = await fetcher(url, {
        credentials: "omit", redirect: "error", signal: AbortSignal.timeout(18_000),
      });
      if (response.redirected || response.status !== 200) {
        reason = response.redirected ? "unexpected redirect" : `HTTP ${response.status}`;
        await response.body?.cancel();
        if (response.redirected || (response.status >= 300 && response.status < 400)) break;
        continue;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!expected || sha256(bytes) === expected) return bytes;
      reason = "SHA-256 mismatch";
    } catch (error) {
      // Do not log response bodies, exception text or private configuration.
      reason = error.name === "TimeoutError" ? "request timed out" : "request failed";
    }
  }
  throw new Error(`${url} — ${reason}`);
}

function jsonObject(bytes, url) {
  try {
    const value = JSON.parse(bytes.toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* Avoid including JSON fragments in the error. */ }
  throw new Error(`${url} — invalid JSON object`);
}

export function entryScript(html, source) {
  const entries = [...html.matchAll(/<script\b[^>]*?\ssrc=(["'])\/browser\/(assets\/index-[\w-]+\.js)\1(?=[\s>])/g)];
  if (entries.length !== 1) throw new Error("expected one browser entry script in " + source);
  return entries[0][2];
}

export async function configHash(host, fetcher = fetch) {
  const url = site(host) + "config.json";
  const bytes = await read(url, fetcher);
  jsonObject(bytes, url);
  return sha256(bytes);
}

export async function snapshot(host, fetcher = fetch) {
  const base = site(host);
  const [config, html, version] = await Promise.all([
    configHash(host, fetcher), read(base + "index.html", fetcher), read(base + "version.json", fetcher),
  ]);
  const previousBuild = jsonObject(version, base + "version.json").version;
  if (typeof previousBuild !== "string" || !/^\d+$/.test(previousBuild)) {
    throw new Error(`${base}version.json — invalid build number`);
  }
  const path = entryScript(html.toString("utf8"), base + "index.html");
  const script = await read(base + path, fetcher);
  if (!script.length || script.equals(html)) throw new Error(`${base}${path} — missing browser entry script`);
  const before = {
    "config.json": config, "index.html": sha256(html), "version.json": sha256(version),
    [path]: sha256(script),
  };
  return { before, previousBuild };
}

export async function verifyPublic(host, files, fetcher = fetch) {
  const base = site(host);
  const entries = Object.entries(files);
  if (!metadata.every(path => Object.hasOwn(files, path)) || entries.some(([path, hash]) =>
    !path.split("/").every(part => /^[\w-][\w.-]*$/.test(part)) ||
    typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))) {
    throw new Error("Invalid public browser manifest");
  }
  entries.push(["", files["index.html"]]); // Also verify the /browser/ landing page.
  const pending = entries.values();
  const deadline = Date.now() + 120_000;
  const failures = [];
  async function worker() {
    for (const [path, expected] of pending) {
      if (failures.length) return;
      if (Date.now() > deadline) throw new Error("Public verification timed out for " + host);
      try {
        await read(base + path, fetcher, expected);
      } catch (error) {
        failures.push(error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  if (failures.length) {
    throw new Error(`${failures.length} public check(s) failed:\n${failures.slice(0, 10).join("\n")}`);
  }
}
