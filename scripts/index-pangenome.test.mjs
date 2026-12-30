import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync } from "node:fs";
import { endianness, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { matches } from "./check-pangenome-version.mjs";

const source = new URL("../eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db", import.meta.url);
const cli = fileURLToPath(new URL("./index-pangenome.mjs", import.meta.url));
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "eg3-path-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, "original.db");
  const output = join(dir, "indexed.db");
  copyFileSync(source, input);
  return { dir, input, output };
}

function index(input, output, ...flags) {
  return spawnSync(process.execPath, [cli, input, output, ...flags], {
    encoding: "utf8", timeout: flags.includes("--native") ? 180_000 : 30_000,
  });
}

test("checks a graph locally or with one conditional HEAD and distinguishes transient failures", async t => {
  const { dir, input, output } = setup(t);
  const etag = '"v2.1"';
  const size = String(readFileSync(input).length);
  const build = index(input, output, "--sidecar", "--etag=" + etag);
  assert.equal(build.status, 0, build.stderr);
  assert.equal(await matches(output, input), true);
  const graph = "https://example.org/region.gbz.db";
  const check = (status, tag = etag, length = size) => matches(output, graph, async (address, options) => {
    assert.equal(address.href, graph);
    assert.equal(options.method, "HEAD");
    assert.equal(options.headers["If-Match"], etag);
    return new Response(null, { status, headers: { ETag: tag, "Content-Length": length } });
  });
  assert.equal(await check(200), true);
  assert.equal(await check(412), false);
  assert.equal(await check(200, '"another"'), false);
  assert.equal(await check(200, etag, "110"), false);
  await assert.rejects(check(503), /503/);
  await assert.rejects(matches(output, graph + "?access=private"), /HTTPS/);
  const other = join(dir, "other.db");
  copyFileSync(input, other);
  const db = new DatabaseSync(other);
  db.exec("PRAGMA user_version=10");
  db.close();
  assert.equal(String(readFileSync(other).length), size);
  assert.equal(await matches(output, other), false);
});

function checkAnchors(db, table) {
  // Independently validated against the GFA using prepare-pangenome-example.mjs.
  const hash = createHash("sha256");
  for (const row of db.prepare(
    `SELECT handle, path_handles FROM ${table} WHERE path_handles IS NOT NULL ORDER BY handle`
  ).iterate()) {
    hash.update(row.handle + ":").update(row.path_handles);
  }
  assert.equal(hash.digest("hex"), "6e0dc5215a58a937855d15174cfbee8d5891b13ae2ea37e73aabd698b4c8de46");
}

test("binds sparse sidecar anchors and paths to the exact original graph", t => {
  const { dir, input, output } = setup(t);
  const bytes = readFileSync(input);
  const etag = '"example-2"';
  const result = index(input, output, "--cache-mib=1", "--sidecar", "--etag=" + etag);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /3588 anchors over 307248 visits on 169 paths/);
  const db = new DatabaseSync(output, { readOnly: true });
  try {
    const block = 65536;
    const hash = data => createHash("sha256").update(data).digest();
    assert.deepEqual({ ...db.prepare("SELECT * FROM eg3_manifest").get() }, {
      format: 1, byte_size: bytes.length, block_size: block, sha256: hash(bytes).toString("hex"), etag,
    });
    const digests = [];
    for (let at = 0; at < bytes.length; at += block) digests.push(hash(bytes.subarray(at, at + block)));
    assert.deepEqual(Buffer.from(db.prepare("SELECT digests FROM eg3_checksums WHERE part=0").get().digests),
      Buffer.concat(digests));
    assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
    assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name IN ('Nodes','ReferenceIndex')").get(), undefined);
    checkAnchors(db, "eg3_anchors");
    const fields = "handle, sample, contig, haplotype, fragment, is_indexed, fw_node, fw_offset";
    db.prepare("ATTACH DATABASE ? AS original").run(input);
    assert.deepEqual(db.prepare(`SELECT ${fields} FROM Paths ORDER BY handle`).all(),
      db.prepare(`SELECT ${fields} FROM original.Paths ORDER BY handle`).all());
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM eg3_path_lengths").get().n, 169);
    assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT handle FROM Paths WHERE sample=? AND haplotype=?")
      .get("HG00438", 1).detail, /SEARCH Paths USING COVERING INDEX eg3_path_lookup/);
  } finally {
    db.close();
  }
  assert.match(index(input, output, "--sidecar").stderr, /Output already exists/);
  assert.deepEqual(readFileSync(input), bytes);
  assert.deepEqual(readdirSync(dir).sort(), ["indexed.db", "original.db"]);
});

function nativeTests() {
  if (!["darwin", "linux"].includes(process.platform) || endianness() !== "LE") {
    return { skip: "Native tests require little-endian macOS or Linux" };
  }
  const probe = spawnSync(process.env.CXX || "c++",
    ["-std=c++17", "-pthread", "-x", "c++", "-", "-lsqlite3", "-o", "/dev/null"], {
      input: "#include <sqlite3.h>\n#if SQLITE_VERSION_NUMBER < 3037000\n#error SQLite STRICT tables required\n#endif\n" +
        "int main() { return sqlite3_libversion_number(); }\n",
    });
  const requirements = "Requires a C++17 compiler and SQLite 3.37+ development files";
  if (process.env.GITHUB_ACTIONS === "true" && process.platform === "linux") {
    assert.equal(probe.status, 0, requirements + "\n" + (probe.error ?? probe.stderr));
  }
  return probe.status === 0 ? {} : { skip: requirements };
}

const native = nativeTests();
test("native and JavaScript sidecars give identical paths, checksums and decoded anchors", native, async t => {
  const { dir, input, output } = setup(t);
  const other = join(dir, "native.pathindex.db");
  const flags = ["--sidecar", '--etag="v2.1"'];
  for (const result of [index(input, output, ...flags), index(input, other, ...flags, "--native")]) {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /3588 anchors over 307248 visits on 169 paths/);
  }
  assert.deepEqual(readFileSync(input), readFileSync(source));
  assert.deepEqual(readdirSync(dir).sort(), ["indexed.db", "native.pathindex.db", "original.db"]);
  assert.equal(await matches(other, input), true);
  assert.equal(await matches(other, "https://example.org/graph.gbz.db", async (_, options) => {
    assert.equal(options.method, "HEAD");
    assert.equal(options.headers["If-Match"], '"v2.1"');
    return new Response(null, { status: 412 });
  }), false);
  const outfile = join(dir, "codec.mjs");
  const codec = new URL("../eg-browser/src/components/pangenome/gbz/codec.ts", import.meta.url);
  buildSync({ entryPoints: [fileURLToPath(codec)], outfile, bundle: true, format: "esm" });
  const { decodePathAnchors } = await import(pathToFileURL(outfile).href);
  const db = new DatabaseSync(other, { readOnly: true });
  try {
    db.prepare("ATTACH DATABASE ? AS js").run(output);
    assert.equal(db.prepare("PRAGMA main.quick_check").get().quick_check, "ok");
    assert.match(db.prepare("EXPLAIN QUERY PLAN SELECT handle FROM main.Paths WHERE sample=? AND haplotype=?")
      .get("HG00438", 1).detail, /SEARCH (main\.)?Paths USING COVERING INDEX eg3_path_lookup/);
    for (const table of ["Paths", "eg3_path_lengths", "eg3_manifest", "eg3_checksums"]) {
      const rows = schema => db.prepare(`SELECT * FROM ${schema}.${table} ORDER BY 1`).all();
      assert.deepEqual(rows("main"), rows("js"), table);
    }
    // Native stores variable-width entries. Decode every sorted occurrence with the browser reader.
    const anchors = schema => db.prepare(
      `SELECT handle, path_handles FROM ${schema}.eg3_anchors ORDER BY handle`
    ).all().map(row => [row.handle, decodePathAnchors(row.path_handles)]);
    assert.deepEqual(anchors("main"), anchors("js"));
  } finally {
    db.close();
  }
});

test("compact anchors preserve all paths and both orientations with bounded gaps", native, async t => {
  const { dir, input, output } = setup(t);
  const result = index(input, output, "--sidecar", "--native", "--compact", '--etag="v2.1"');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await matches(output, input), true);
  const outfile = join(dir, "reader.mjs");
  buildSync({ stdin: {
    contents: 'export { GbzRecord } from "./record"; export { decodePathAnchors } from "./codec";',
    resolveDir: fileURLToPath(new URL("../eg-browser/src/components/pangenome/gbz/", import.meta.url)),
  }, outfile, bundle: true, format: "esm" });
  const { GbzRecord, decodePathAnchors } = await import(pathToFileURL(outfile).href);
  const db = new DatabaseSync(output, { readOnly: true });
  try {
    db.prepare("ATTACH DATABASE ? AS graph").run(input);
    assert.equal(db.prepare("SELECT format FROM eg3_manifest").get().format, 2);
    assert.equal(db.prepare("PRAGMA main.quick_check").get().quick_check, "ok");
    const records = new Map();
    let stored = 0, seen = 0, references = 0, longest = 0;
    for (const row of db.prepare("SELECT * FROM graph.Nodes LEFT JOIN eg3_anchors USING(handle)").iterate()) {
      const anchors = row.path_handles ? decodePathAnchors(row.path_handles) : [];
      stored += anchors.length;
      records.set(row.handle, new GbzRecord(row, anchors));
    }
    assert.ok(stored < 3588, "Should omit intermediate donor positions");
    const paths = db.prepare("SELECT * FROM graph.Paths JOIN eg3_path_lengths ON path_handle=handle").all();
    assert.equal(paths.length, 169);
    for (const path of paths) {
      if (path.is_indexed) ++references;
      for (const reverse of [0, 1]) {
        const key = reverse ? "rev" : "fw";
        let pos = { node: path[key + "_node"], offset: path[key + "_offset"] };
        let bp = reverse ? path.length_bp : 0, step = 0, last = 0;
        while (pos) {
          const record = records.get(pos.node);
          if (reverse) bp -= record.sequenceLength;
          const next = record.lf(pos.offset);
          const anchor = record.anchorAt(pos.offset);
          if (step === 0 || !next || (path.is_indexed && step % 100 === 0)) assert.ok(anchor);
          if (anchor) {
            assert.equal(anchor.seqId, path.handle * 2 + reverse);
            assert.equal(anchor.bpOffset, bp);
            longest = Math.max(longest, step - last);
            last = step;
            ++seen;
          }
          assert.ok(step - last < (path.is_indexed ? 100 : 512));
          if (!reverse) bp += record.sequenceLength;
          pos = next;
          ++step;
        }
        assert.equal(bp, reverse ? 0 : path.length_bp);
      }
    }
    assert.ok(references > 0 && longest > 100 && longest <= 512);
    assert.equal(seen, stored);
  } finally {
    db.close();
  }
});

test("a failed native walk leaves the source intact and removes its temporary files", native, t => {
  const { dir, input, output } = setup(t);
  const db = new DatabaseSync(input);
  db.exec("UPDATE ReferenceIndex SET node_offset=999 WHERE path_handle=0");
  db.close();
  const before = readFileSync(input);
  const result = index(input, output, "--sidecar", "--native");
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Reference index mismatch/);
  assert.deepEqual(readFileSync(input), before);
  assert.deepEqual(readdirSync(dir), ["original.db"]);
});

test("groups digests across a 128 MiB boundary and accepts an absent ETag", t => {
  const { input, output } = setup(t);
  // SQLite ignores this sparse tail but the version check covers every file byte.
  truncateSync(input, 2048 * 65536 + 1);
  const result = index(input, output, "--sidecar", "--cache-mib=4");
  assert.equal(result.status, 0, result.stderr);
  const db = new DatabaseSync(output, { readOnly: true });
  try {
    assert.equal(db.prepare("SELECT etag FROM eg3_manifest").get().etag, null);
    const rows = db.prepare("SELECT part, digests FROM eg3_checksums ORDER BY part").all();
    assert.deepEqual(rows.map(row => [row.part, row.digests.length]), [[0, 65536], [1, 32]]);
    assert.deepEqual(Buffer.from(rows[1].digests), createHash("sha256").update(Buffer.alloc(1)).digest());
  } finally {
    db.close();
  }
});

test("rejects invalid sidecar flags and uncheckpointed databases", t => {
  const { dir, input, output } = setup(t);
  for (const flags of [
    ["--sidecar", "--sidecar"], ['--etag="abc"'], ["--sidecar", "--etag=*"],
    ["--native"], ["--sidecar", "--native", "--native"], ["--native", "--sidecar", "--cache-mib=1"],
    ["--compact"], ["--compact", "--sidecar"], ["--native", "--sidecar", "--compact", "--compact"],
    ["--sidecar", '--etag=W/"abc"'], ["--sidecar", '--etag="a","b"'], ["--sidecar", "--etag=abc"],
    ["--sidecar", `--etag="${"a".repeat(257)}"`],
  ]) {
    assert.match(index(input, output, ...flags).stderr, /Usage/);
  }
  const db = new DatabaseSync(input);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA user_version=1");
  try {
    assert.match(index(input, output, "--sidecar").stderr, /checkpoint/);
  } finally {
    db.close();
  }
  assert.match(index(input, output, "--sidecar").stderr, /WAL/);
  assert.match(index(input, output, "--sidecar", "--native").stderr, /WAL/);
  assert.deepEqual(readdirSync(dir), ["original.db"]);
});

test("evicts records with a small cache without changing the index", t => {
  const { dir, input, output } = setup(t);
  const other = join(dir, "small.db");
  for (const invalid of ["--cache-mib=0", "--cache-mib=65", "--cache-mib=1.5"]) {
    assert.match(index(input, other, invalid).stderr, /Usage/);
  }
  for (const result of [index(input, output), index(input, other, "--cache-mib=1")]) {
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(readFileSync(other), readFileSync(output));
});

test("indexes both orientations and preserves the original, even on a repeat run", t => {
  const { dir, input, output } = setup(t);
  const result = index(input, output);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /3588 anchors over 307248 visits on 169 paths/);
  const db = new DatabaseSync(output, { readOnly: true });
  try {
    assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM eg3_path_lengths").get().n, 169);
    assert.equal(db.prepare("SELECT length_bp FROM eg3_path_lengths WHERE path_handle=0").get().length_bp,
      31363898 - 31350872);
    const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT handle, fw_node FROM Paths
      WHERE sample=? AND contig=? AND haplotype=? AND fragment<=? ORDER BY fragment DESC LIMIT 1`);
    assert.match(plan.get("GRCh38", "chr6", 0, 31502000).detail, /SEARCH Paths USING INDEX eg3_path_lookup/);
    const locate = db.prepare("EXPLAIN QUERY PLAN SELECT handle FROM Paths WHERE sample=? AND haplotype=?");
    assert.match(locate.get("HG00438", 1).detail, /SEARCH Paths USING COVERING INDEX eg3_path_lookup/);
    checkAnchors(db, "Nodes");
  } finally {
    db.close();
  }
  const previous = readFileSync(output);
  assert.match(index(input, output).stderr, /Output already exists/);
  assert.match(index(input, input).stderr, /Output already exists/);
  assert.match(index(output, join(dir, "second.db")).stderr, /already has path_handles/);
  assert.deepEqual(readFileSync(input), readFileSync(source));
  assert.deepEqual(readFileSync(output), previous);
  assert.deepEqual(readdirSync(dir).sort(), ["indexed.db", "original.db"]);
});

for (const [issue, sql, message] of [
  ["unsupported version", "UPDATE Tags SET value='GBZ-base version 3' WHERE key='version'", /version 4 database/],
  ["missing node", "DELETE FROM Nodes WHERE handle=2", /Missing graph node/],
  ["invalid offset", "UPDATE Paths SET fw_offset=-1 WHERE handle=1", /Invalid visit offset/],
  ["unsafe bounds", "UPDATE Paths SET fragment=9007199254740991 WHERE handle=1", /Invalid path bounds/],
  ["stale reference", "UPDATE ReferenceIndex SET node_offset=999 WHERE path_handle=0", /Reference index mismatch/],
]) {
  test("rejects " + issue + " without leaving a partial database", t => {
    const { dir, input, output } = setup(t);
    const db = new DatabaseSync(input);
    db.exec(sql);
    db.close();
    const before = readFileSync(input);
    for (const flags of [[], ["--sidecar"]]) {
      const failed = index(input, output, ...flags);
      assert.equal(failed.status, 1, failed.stderr);
      assert.match(failed.stderr, message);
    }
    assert.deepEqual(readFileSync(input), before);
    assert.deepEqual(readdirSync(dir), ["original.db"]);
  });
}
