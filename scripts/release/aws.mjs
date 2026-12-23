import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { bucket, checkDestination, distribution, invalidate, target } from "../../eg-browser/scripts/deploy.mjs";

const last = ["index.html", "version.json"];
const types = {
  ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain", ".svg": "image/svg+xml",
};
function contentType(name) {
  // Only the two versioned graph assets belong in the Full build.
  if (/^assets\/sqlite3-[\w-]{8}\.wasm$/.test(name)) return "application/wasm";
  if (/^assets\/micb-kir3dl1\.gbz-[\w-]{8}\.db$/.test(name)) return "application/octet-stream";
  return types[extname(name)];
}
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const cli = (...args) => execFileSync("aws", args, {
  stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, AWS_DEFAULT_OUTPUT: "json", AWS_PAGER: "" },
});

export function aws(run = cli) {
  function inventory() {
    const { Contents } = JSON.parse(run("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", "browser/"));
    const objects = Object.create(null);
    for (const { Key, ETag, Size } of Contents) {
      if (!/^browser\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(Key) || !ETag) {
        throw new Error("Unexpected object under browser/");
      }
      objects[Key.slice(8)] = { tag: ETag, size: Size };
    }
    return objects;
  }

  function prepare(ctx) {
    checkDestination(run);
    const old = inventory();
    const backup = join(ctx.dir, "before");
    mkdirSync(backup, { mode: 0o700 });
    run("s3", "sync", target, backup, "--only-show-errors", "--checksum-mode", "ENABLED");
    const current = inventory();
    for (const [name, obj] of Object.entries(old)) {
      const bytes = readFileSync(join(backup, name));
      if (current[name]?.tag !== obj.tag || bytes.length !== obj.size) throw new Error("Backup mismatch for " + name);
      obj.sha = digest(bytes);
    }
    for (const [name, hash] of Object.entries(ctx.before)) {
      if (old[name]?.sha !== hash) throw new Error("Public site differs from S3 for " + name);
    }
    for (const [name, hash] of Object.entries(ctx.files)) {
      if (!contentType(name) || name === "config.json") throw new Error("Unexpected release file " + name);
      if (old[name] && old[name].sha !== hash) {
        const meta = JSON.parse(run("s3api", "head-object", "--bucket", bucket, "--key", "browser/" + name));
        if (meta.ContentEncoding || meta.WebsiteRedirectLocation || !meta.ContentType) {
          throw new Error("Review custom S3 headers before replacing " + name);
        }
        old[name].type = meta.ContentType;
        old[name].cache = meta.CacheControl;
      }
    }
    writeFileSync(join(ctx.dir, "s3.json"), JSON.stringify(old), { flag: "wx", mode: 0o600 });
  }

  function transfer(ctx, restoring) {
    checkDestination(run);
    const old = JSON.parse(readFileSync(join(ctx.dir, "s3.json")));
    for (const [name, sha] of Object.entries(ctx.before)) {
      if (old[name]?.sha !== sha) throw new Error("Invalid S3 backup manifest for " + name);
    }
    const current = inventory();
    const dir = restoring ? join(ctx.dir, "before") : ctx.site;
    const names = [...Object.keys(ctx.files).filter(name => !last.includes(name)), ...last];
    const changes = [];
    for (const name of names) {
      if (name === "config.json" || !contentType(name)) throw new Error("Unexpected release file " + name);
      const prior = old[name];
      const sha = ctx.files[name];
      if (restoring && (!prior || (!last.includes(name) && prior.sha === sha))) continue; // Keep new assets for open tabs.
      const tag = current[name]?.tag;
      if (restoring && tag === prior.tag) continue;
      if (restoring) {
        if (digest(readFileSync(join(dir, name))) !== prior.sha) throw new Error("Bad S3 backup for " + name);
        const live = tag && digest(run("s3", "cp", target + name, "-", "--only-show-errors"));
        if (live === prior.sha) continue;
        if (live !== sha) throw new Error("Refusing to overwrite a later change to " + name);
      } else {
        if (tag !== prior?.tag) throw new Error("S3 changed since backup for " + name);
        if (prior?.sha === sha) continue;
      }
      changes.push({ name, tag, hash: restoring ? prior.sha : sha,
        type: restoring ? prior.type : contentType(name),
        cache: restoring ? prior.cache : last.includes(name) ? "no-cache" : undefined });
    }
    function guard() {
      const live = inventory();
      for (const name of Object.keys(ctx.before)) {
        if (restoring && name === "config.json") continue;
        const expected = restoring && last.includes(name) ? current : old;
        if (live[name]?.tag !== expected[name]?.tag) {
          throw new Error("S3 changed before switch for " + name);
        }
      }
    }
    // Every write is conditional. S3 verifies the actual bytes against the pinned SHA-256.
    function put({ name, tag, hash, type, cache }) {
      run("s3api", "put-object", "--bucket", bucket, "--key", "browser/" + name,
        "--body", join(dir, name), "--content-type", type, ...(cache ? ["--cache-control", cache] : []),
        "--checksum-sha256", Buffer.from(hash, "hex").toString("base64"),
        ...(tag ? ["--if-match", tag] : ["--if-none-match", "*"]));
    }
    guard();
    for (const item of changes) if (!last.includes(item.name)) put(item);
    guard();
    for (const item of changes) if (last.includes(item.name)) put(item);
    const { Invalidation } = JSON.parse(invalidate(run));
    run("cloudfront", "wait", "invalidation-completed", "--distribution-id", distribution, "--id", Invalidation.Id);
  }

  return { prepare, publish: ctx => transfer(ctx, false), restore: ctx => transfer(ctx, true) };
}
