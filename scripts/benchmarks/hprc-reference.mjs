// Optional public data check. Run manually, never as part of the app or CI.
// HTTP reads are pinned to one object and limited to 36 x 512 KiB (18 MiB).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import sqliteInit from "@sqlite.org/sqlite-wasm";

const release = "https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/";
const url = release + "hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db";
const etag = '"eaf5aa05b1f22aafcff32b94a18b34a9-1199"';
const size = 10050412544;
const region = "chr6:31502001-31505200";
const dir = mkdtempSync(join(tmpdir(), "eg3-hprc-"));
const source = new URL("../../eg-browser/src/components/pangenome/", import.meta.url);
const blocks = new Map();
const block = 512 * 1024;
let reads = 0;

// Aggregate SQLite VFS requests into larger blocks for this command-line test.
const remote = {
  size,
  read(offset, length) {
    const start = Math.floor(offset / block) * block;
    const end = Math.min(size, start + block) - 1;
    assert.ok(offset >= 0 && offset + length - 1 <= end && ++reads <= 600);
    if (!blocks.has(start)) {
      assert.ok(blocks.size < 36, "HPRC request budget exhausted");
      const headers = join(dir, "headers");
      const data = execFileSync("curl", [
        "--disable", "--silent", "--show-error", "--fail", "--max-time", "20", "--max-filesize", String(block),
        "--range", start + "-" + end, "--header", "If-Match: " + etag, "--dump-header", headers, url,
      ], { maxBuffer: 2 * block });
      const response = readFileSync(headers, "utf8");
      assert.match(response, /^HTTP\/[\d.]+ 206\b/m);
      assert.equal(response.match(/^content-range: (.*)$/im)?.[1], "bytes " + start + "-" + end + "/" + size);
      assert.equal(response.match(/^etag: (.*)$/im)?.[1], etag);
      assert.equal(data.length, end - start + 1);
      blocks.set(start, data);
    }
    return blocks.get(start).subarray(offset - start, offset - start + length);
  },
};

try {
  const files = ["fileVfs", "record"].map(name => fileURLToPath(new URL("gbz/" + name + ".ts", source)));
  buildSync({ entryPoints: files, bundle: true, format: "esm", outdir: dir, outExtension: { ".js": ".mjs" } });
  const { installFileVfs } = await import(pathToFileURL(join(dir, "fileVfs.mjs")).href);
  const { GbzRecord } = await import(pathToFileURL(join(dir, "record.mjs")).href);
  const sqlite = await sqliteInit();
  const vfs = installFileVfs(sqlite);
  function inspect(reader) {
    const filename = vfs.add(reader);
    const db = new sqlite.oo1.DB({ filename, flags: "r", vfs: vfs.name });
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA cache_size=-8192");
      const query = (sql, ...bind) => db.exec({ sql, bind, rowMode: "object", returnValue: "resultRows" });
      const [ref] = query("SELECT handle, fragment FROM Paths WHERE sample='GRCh38' AND haplotype=0 " +
        "AND contig='chr6' AND is_indexed=1 AND fragment<=31502000 ORDER BY fragment DESC LIMIT 1");
      const offset = 31502000 - ref.fragment;
      const [pos] = query("SELECT * FROM ReferenceIndex WHERE path_handle=? AND path_offset<=? " +
        "ORDER BY path_offset DESC LIMIT 1", ref.handle, offset);
      let cursor = { node: pos.node_handle, offset: pos.node_offset }, sequence = "", steps = 0;
      const start = offset - pos.path_offset;
      while (sequence.length < start + 3200) {
        assert.ok(cursor && ++steps <= 5000);
        const record = new GbzRecord(query("SELECT handle, sequence, bwt, edges FROM Nodes WHERE handle=?", cursor.node)[0]);
        sequence += record.sequence;
        cursor = record.lf(cursor.offset);
      }
      return {
        bases: sequence.slice(start, start + 3200), steps, checkpoint: pos.path_offset,
        hasAnchors: !!db.selectValue("SELECT 1 FROM pragma_table_info('Nodes') WHERE name='path_handles'"),
        donor: query("SELECT haplotype, contig, MAX(is_indexed) AS indexed FROM Paths WHERE sample='HG00438' " +
          "AND contig IN ('CM089172.1','CM089191.1') GROUP BY haplotype, contig"),
      };
    } catch (error) {
      throw reader.failure ?? error;
    } finally {
      db.close();
      vfs.remove(filename);
    }
  }
  const demo = readFileSync(new URL("example/micb-kir3dl1.gbz.db", source));
  const local = inspect({ size: demo.length, read: (at, n) => demo.subarray(at, at + n) });
  const { bases, ...details } = inspect(remote);
  assert.equal(bases.length, 3200);
  assert.equal(bases, local.bases);
  const sha256 = createHash("sha256").update(bases).digest("hex");
  console.log(JSON.stringify({ url, etag, region, ...details, sha256, reads,
    requests: blocks.size, bytes: [...blocks.values()].reduce((n, item) => n + item.length, 0) }, null, 2));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
