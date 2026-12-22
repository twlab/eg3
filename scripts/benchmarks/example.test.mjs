import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import { buildExample, download } from "./example.mjs";

const bytes = readFileSync(download);
const files = unzipSync(bytes);
const project = unzipSync(files["demo-genes.eg3.zip"]);
const guide = readFileSync(new URL("../../docs/docs/use-the-browser/custom-genome-example.md", import.meta.url),
  "utf8").replaceAll("\r\n", "\n");

test("the guide download can be reproduced from this checkout", () => {
  assert.deepEqual(bytes, Buffer.from(buildExample()), "Rebuild with node scripts/benchmarks/example.mjs");
  assert.ok(guide.includes(download.pathname.split("/").pop()));
  assert.deepEqual(Object.keys(files).sort(), [
    "README.txt", "demo-genes.eg3.zip", "example.fa", "example.fa.fai", "example.gff3", "example.gtf",
  ]);
});

test("the FASTA, byte index and project agree with the guide and offline instructions", () => {
  assert.deepEqual(project["reference.fa"], files["example.fa"]);
  assert.deepEqual(project["reference.fa.fai"], files["example.fa.fai"]);
  const { region } = JSON.parse(strFromU8(project["project.json"]));
  assert.equal(region, "ctgA:11-85");
  const dna = strFromU8(files["example.fa"]);
  const sequences = dna.trim().slice(1).split(">").map(record => {
    const [header, ...lines] = record.trim().split("\n");
    return { name: header.split(" ")[0], sequence: lines.join("") };
  });
  assert.deepEqual(sequences.map(({ name, sequence }) => [name, sequence.length]), [["ctgA", 120], ["ctgB", 80]]);
  const index = strFromU8(files["example.fa.fai"]).trim().split("\n");
  assert.equal(index.length, sequences.length);
  for (const [i, { name, sequence }] of sequences.entries()) {
    const [id, ...fields] = index[i].split("\t");
    const [size, offset, bases, width] = fields.map(Number);
    assert.equal(id, name);
    assert.equal(size, sequence.length);
    for (let j = 0; j < size; j++) assert.equal(dna[offset + Math.floor(j / bases) * width + j % bases], sequence[j]);
  }
  const expected = ">" + region + "\n" + sequences[0].sequence.slice(10, 85);
  for (const text of [guide, strFromU8(files["README.txt"])]) assert.ok(text.includes(expected));
});

test("GTF, GFF3 and the prepared searchable refBed agree on both transcripts and the skipped exon", () => {
  const data = "track-001.refbed.gz";
  assert.ok(project[data + ".tbi"].length);
  assert.equal(gunzipSync(project[data + ".names.tsv.gz"]).toString().trim(),
    "DEMO1\tctgA\t10\t85\t+\tDEMO_G1\tDEMO_T1,DEMO_T2");
  const bed = gunzipSync(project[data]).toString().trim().split("\n").map(row => row.split("\t"));
  for (const [id, exons] of [["DEMO_T1", [[11, 20], [36, 47], [71, 85]]], ["DEMO_T2", [[11, 20], [71, 85]]]]) {
    for (const file of ["example.gtf", "example.gff3"]) {
      const rows = strFromU8(files[file]).trim().split("\n").map(row => row.split("\t"));
      const intervals = rows.filter(r => r[0] === "ctgA" && r[2] === "exon" && r[8].includes(id))
        .map(r => [Number(r[3]), Number(r[4])]);
      assert.deepEqual(intervals, exons);
    }
    const track = bed.find(row => row[7] === id);
    assert.equal(track[6], "DEMO1");
    assert.deepEqual(track[9].split(",").map(Number), exons.map(([start]) => start - 1));
    assert.deepEqual(track[10].split(",").map(Number), exons.map(([, end]) => end));
  }
});
