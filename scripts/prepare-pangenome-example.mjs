// Offline compatibility check for the public MICB/KIR3DL1 example only.
// The working set includes all walks. See docs/phase-19a.md before running.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants, copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

const revision = "bae567f73e5cb2777aec0ed4fea56b05f27b7409";
const [input, gfa, output] = process.argv.slice(2);
if (!output) throw new Error("Expected input.gbz.db micb-kir3dl1.gfa output.gbz.db");
assert.ok(statSync(input).size < 1024 ** 2, "Use only the small upstream example");
assert.ok(statSync(gfa).size < 1024 ** 2, "Expected the MICB/KIR3DL1 GFA");
const source = readFileSync(gfa, "utf8");
assert.equal(createHash("sha256").update(source).digest("hex"),
  "983be583a999cbf6515d555cb857ce106aa104953e2ba5867dc61342403c909c",
  "Expected the pinned MICB/KIR3DL1 GFA");

// Exercise exactly the reader we are evaluating, without bringing its
// dependencies or the rest of the experimental app into the main build.
async function reader(dir) {
  for (const file of ["codec.ts", "record.ts"]) {
    const spec = revision + ":eg-tracks/src/getRemoteData/gbz/" + file;
    writeFileSync(join(dir, file), execFileSync("git", ["show", spec]));
  }
  const outfile = join(dir, "reader.mjs");
  buildSync({ entryPoints: [join(dir, "record.ts")], outfile, bundle: true, format: "esm" });
  return (await import(pathToFileURL(outfile).href)).GbzRecord;
}

const walks = new Map();
for (const line of source.split("\n")) {
  const [kind, sample, hap, contig, start, end, walk] = line.split("\t");
  if (kind !== "W") continue;
  const nodes = Array.from(walk.matchAll(/([<>])(\d+)/g),
    ([, sign, id]) => 2 * Number(id) + Number(sign === "<"));
  walks.set([sample, hap, contig, start].join("#"), { nodes, length: end - start });
}
assert.equal(walks.size, 169);

// Use the branch's fixed-width format with four-byte fields and base zero.
// These widths are deliberately generous for this tiny graph.
function encode(entries) {
  const bytes = Buffer.alloc(4 + entries.length * 12);
  bytes.writeUInt16LE(entries.length);
  bytes[2] = 0x3f;
  entries.sort((a, b) => a.nodeOffset - b.nodeOffset);
  entries.forEach(({ nodeOffset, seqId, bpOffset }, i) => {
    bytes.writeUInt32LE(nodeOffset, 4 + i * 12);
    bytes.writeUInt32LE(seqId, 8 + i * 12);
    bytes.writeUInt32LE(bpOffset, 12 + i * 12);
  });
  return bytes;
}

function indexExample(db, GbzRecord) {
  const rows = db.prepare("SELECT * FROM Nodes").all();
  const records = new Map(rows.map(row => [row.handle, new GbzRecord(row)]));
  assert.equal(records.size, 5782);
  const anchors = new Map();
  let visits = 0;
  for (const p of db.prepare("SELECT * FROM Paths").all()) {
    const key = [p.sample, p.haplotype, p.contig, p.fragment].join("#");
    const walk = walks.get(key);
    assert.ok(walk, "Unexpected or duplicate path " + key);
    walks.delete(key);
    for (const reverse of [false, true]) {
      const nodes = reverse ? walk.nodes.toReversed().map(id => id ^ 1) : walk.nodes;
      const seqId = 2 * p.handle + Number(reverse);
      let pos = reverse ? { node: p.rev_node, offset: p.rev_offset }
        : { node: p.fw_node, offset: p.fw_offset };
      // An anchor always names the left edge in forward path coordinates.
      let bp = reverse ? walk.length : 0;
      for (const [i, id] of nodes.entries()) {
        assert.equal(pos?.node, id, key);
        const record = records.get(id);
        if (reverse) bp -= record.sequenceLength;
        if (i % 100 === 0 || i === nodes.length - 1) {
          if (!anchors.has(id)) anchors.set(id, []);
          anchors.get(id).push({ nodeOffset: pos.offset, seqId, bpOffset: bp });
        }
        if (!reverse) bp += record.sequenceLength;
        pos = record.lf(pos.offset);
        visits++;
      }
      assert.equal(pos, null, key);
      assert.equal(bp, reverse ? 0 : walk.length, key);
    }
  }
  assert.equal(walks.size, 0);
  assert.equal(visits, 307248);

  db.exec("BEGIN; ALTER TABLE Nodes ADD COLUMN path_handles BLOB");
  const update = db.prepare("UPDATE Nodes SET path_handles = ? WHERE handle = ?");
  for (const [id, entries] of anchors) update.run(encode(entries), id);
  db.exec("COMMIT");
  for (const row of db.prepare("SELECT * FROM Nodes WHERE path_handles IS NOT NULL").all()) {
    const record = new GbzRecord({ ...row, pathHandles: row.path_handles });
    for (const anchor of anchors.get(row.handle)) {
      assert.deepEqual(record.anchorAt(anchor.nodeOffset), anchor);
    }
    anchors.delete(row.handle);
  }
  assert.equal(anchors.size, 0);
}

const dir = mkdtempSync(join(tmpdir(), "eg3-micb-"));
try {
  const GbzRecord = await reader(dir);
  const copy = join(dir, "indexed.db");
  copyFileSync(input, copy);
  const db = new DatabaseSync(copy);
  try {
    indexExample(db, GbzRecord);
  } finally {
    db.close();
  }
  copyFileSync(copy, output, constants.COPYFILE_EXCL);
  console.log("Verified 169 paths in both directions against the GFA. Wrote", output);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
