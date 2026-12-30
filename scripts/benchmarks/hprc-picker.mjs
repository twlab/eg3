// Generate the small menu used only for the pinned HPRC release 2 shortcut.
// No node IDs, query positions or projected data come from this file.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

const [index, ...extra] = process.argv.slice(2);
assert(index && !extra.length, "Usage: node scripts/benchmarks/hprc-picker.mjs INDEX.pathindex.db");
const db = new DatabaseSync(index, { readOnly: true });
try {
  const { sha256, format } = db.prepare("SELECT sha256, format FROM eg3_manifest").get();
  assert.equal(format, 2);
  const refs = [];
  const donors = new Map();
  for (const row of db.prepare(`SELECT sample, haplotype, contig, MAX(is_indexed) AS indexed, COUNT(*) AS fragments
    FROM Paths GROUP BY sample, haplotype, contig ORDER BY MIN(handle)`).iterate()) {
    const { sample, haplotype, contig, indexed, fragments } = row;
    // Reference lookup requires all contigs. The donor dropdown needs
    // only the sample and haplotype, so keep one real row for each pair.
    const entry = [sample, haplotype, contig, fragments];
    if (indexed) refs.push(entry);
    else if (!donors.has(sample + "#" + haplotype)) donors.set(sample + "#" + haplotype, entry);
  }
  assert(refs.length && donors.size);
  console.log(JSON.stringify({ sha256, refs, donors: [...donors.values()] }));
} finally {
  db.close();
}
