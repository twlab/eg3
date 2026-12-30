// Check an EG3 path index against a local graph (full digest) or a public
// source (one conditional HEAD). Exit 1 for a mismatch, 2 if inconclusive.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

function manifest(index) {
  const db = new DatabaseSync(index, { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
    const rows = db.prepare("SELECT * FROM eg3_manifest LIMIT 2").all();
    const entry = rows[0];
    if (rows.length !== 1 || ![1, 2].includes(entry.format) || entry.block_size !== 65536 ||
        !Number.isSafeInteger(entry.byte_size) || entry.byte_size < 100 ||
        !/^[0-9a-f]{64}$/.test(entry.sha256)) throw new Error("Unsupported path index.");
    return entry;
  } finally {
    db.close();
  }
}

export async function matches(index, graph, request = fetch) {
  const { etag, byte_size: size, sha256 } = manifest(index);
  if (!/^\w+:\/\//.test(graph)) {
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of createReadStream(graph)) {
      bytes += chunk.length;
      hash.update(chunk);
    }
    return bytes === size && hash.digest("hex") === sha256;
  }
  const url = new URL(graph);
  if (url.protocol !== "https:" || url.search || url.hash || url.password || url.username) {
    throw new Error("Use a direct public HTTPS graph URL without credentials or parameters.");
  }
  if (typeof etag !== "string" || !/^"[!#-~]{1,256}"$/.test(etag)) {
    throw new Error("This index has no strong ETag. Check the local graph by SHA-256 instead.");
  }
  const response = await request(url, {
    method: "HEAD", redirect: "error", headers: { "If-Match": etag },
    cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  if (response.status === 412) return false;
  if (response.status !== 200) throw new Error("Graph host returned HTTP " + response.status);
  const tag = response.headers.get("etag");
  const length = response.headers.get("content-length");
  if (!tag || length === null || !/^\d+$/.test(length)) throw new Error("Missing ETag or Content-Length.");
  return tag === etag && Number(length) === size;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [index, graph, ...args] = process.argv.slice(2);
    if (!index || !graph || args.length) {
      throw new Error("Usage: node scripts/check-pangenome-version.mjs index.pathindex.db graph.gbz.db|https://...");
    }
    if (await matches(index, graph)) {
      console.log(graph.startsWith("https://") ? "Source ETag and size match." : "Source SHA-256 and size match.");
    } else {
      console.error("Graph and index do not match. Check the source release and rebuild the pair.");
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Unable to check graph version.", error.message);
    process.exitCode = 2;
  }
}
