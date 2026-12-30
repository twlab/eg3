import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";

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
  return spawnSync(process.execPath, [cli, input, output, ...flags], { encoding: "utf8", timeout: 30_000 });
}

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
    // Independently validated against the GFA using prepare-pangenome-example.mjs.
    const hash = createHash("sha256");
    for (const row of db.prepare(
      "SELECT handle, path_handles FROM Nodes WHERE path_handles IS NOT NULL ORDER BY handle"
    ).iterate()) {
      hash.update(row.handle + ":").update(row.path_handles);
    }
    assert.equal(hash.digest("hex"), "6e0dc5215a58a937855d15174cfbee8d5891b13ae2ea37e73aabd698b4c8de46");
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
    const failed = index(input, output);
    assert.equal(failed.status, 1, failed.stderr);
    assert.match(failed.stderr, message);
    assert.deepEqual(readFileSync(input), before);
    assert.deepEqual(readdirSync(dir), ["original.db"]);
  });
}
