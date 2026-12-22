import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expectedBases, geneSymbol, makeAnnotation, makeReference } from "./inputs.mjs";

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "eg3-inputs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const digest = data => createHash("sha256").update(data).digest("hex");

test("FASTA has stable bytes, a matching five-column index and a partial final line", async t => {
  const dir = await directory(t);
  const size = 1_000_010;
  const input = await makeReference(dir, size);
  assert.equal(input.sha256, "cca058aa006544f4e8c3682a45f450ac6fd938a6141178ee16b550fc6f15b259");
  const fasta = await readFile(input.fasta);
  const fai = await readFile(input.fai);
  assert.equal(input.bytes, 9 + size + Math.ceil(size / 80));
  assert.equal(input.bytes, fasta.length);
  assert.equal(input.sha256, digest(fasta));
  assert.equal(input.faiBytes, fai.length);
  assert.equal(input.faiSha256, digest(fai));
  assert.equal(fai.toString(), "chrDemo\t1000010\t9\t80\t81\n");
  assert.equal(fasta.subarray(0, 9).toString(), ">chrDemo\n");
  assert.equal(fasta.subarray(-11).toString(), "TGAGACGTGA\n");
  const bases = fasta.subarray(9).toString().replaceAll("\n", "");
  assert.equal(bases.length, size);
  for (const start of [1, 79, 999_971]) {
    assert.equal(expectedBases(start, 40), bases.slice(start - 1, start + 39));
  }
  await assert.rejects(makeReference(dir, size), { code: "EEXIST" });
});

test("short and exactly wrapped FASTA inputs end with one LF", async t => {
  const dir = await directory(t);
  for (const length of [10, 80, 160]) {
    const data = await makeReference(dir, length);
    const line = Math.min(80, length);
    assert.equal(await readFile(data.fai, "ascii"), `chrDemo\t${length}\t9\t${line}\t${line + 1}\n`);
    const text = await readFile(data.fasta, "ascii");
    assert.equal(text, ">chrDemo\n" + expectedBases(1, length).match(/.{1,80}/g).join("\n") + "\n");
  }
});

test("one-based expected sequence works beyond signed 32-bit offsets", () => {
  assert.equal(expectedBases(2 ** 31 - 9, 24), "GGTCTATGGGACTCTCTAGGTAAA");
  assert.equal(expectedBases(3_000_000_000 - 23, 24), "CCGCTGCTGAAACTCGCGGGGTTT");
  assert.throws(() => expectedBases(0, 1), RangeError);
});

test("the last GTF locus has two models sharing the first and last exons", async t => {
  const input = await makeAnnotation(await directory(t), 100);
  const text = await readFile(input.gtf, "ascii");
  assert.equal(input.genes, 100);
  assert.equal(input.transcripts, 200);
  assert.equal(input.bytes, text.length);
  assert.equal(input.sha256, digest(text));
  assert.equal(input.sha256, "65607224c1c8b2a36c3369135bc80625c72b9c2dac33054e3822316b52c8db63");
  assert.equal(geneSymbol(50_000), "DEMO050000");
  const lines = text.trimEnd().split("\n");
  assert.equal(lines.length, 700);
  const last = lines.slice(-7).map(row => row.split("\t"));
  assert.deepEqual(last.map(row => row.slice(2, 5)), [
    ["transcript", "99101", "99900"],
    ["exon", "99101", "99250"],
    ["exon", "99401", "99500"],
    ["exon", "99751", "99900"],
    ["transcript", "99101", "99900"],
    ["exon", "99101", "99250"],
    ["exon", "99751", "99900"],
  ]);
  for (const [i, row] of last.entries()) {
    assert.equal(row[0], "chrDemo");
    assert.equal(row[6], "+");
    assert.equal(row[8], `gene_id "DEMO000100_G"; transcript_id "DEMO000100_T${i < 4 ? 1 : 2}"; gene_name "DEMO000100";`);
  }
});

test("out-of-range or fractional fixture sizes fail before writing", async t => {
  const dir = await directory(t);
  for (const size of [0, -1, NaN, 1.5, 3_000_000_001]) await assert.rejects(makeReference(dir, size), RangeError);
  for (const count of [0, 1.3, 50_001]) await assert.rejects(makeAnnotation(dir, count), RangeError);
});
