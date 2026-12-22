import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";

const examples = JSON.parse(readFileSync(new URL("./examples.json", import.meta.url)));
const downloads = new URL("../../docs/static/downloads/genomes/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", downloads)));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function readZip(name, expected) {
  const bytes = readFileSync(new URL(name, downloads));
  assert.deepEqual(expected[name], { bytes: bytes.length, sha256: digest(bytes) });
  return unzipSync(bytes);
}

// Read the Ensembl transcript rows directly, independent of the browser's
// converter. Keep GTF's inclusive coordinates throughout these checks.
function readGtf(bytes) {
  const transcripts = new Map();
  for (const line of strFromU8(bytes).split("\n")) {
    const [chr, , type, start, end, , strand, , attrs] = line.split("\t");
    if (!["transcript", "exon", "CDS", "stop_codon"].includes(type)) continue;
    const [, id] = /transcript_id "([^"]+)"/.exec(attrs);
    if (type === "transcript") {
      const [, geneId] = /gene_id "([^"]+)"/.exec(attrs);
      const symbol = attrs.match(/gene_name "([^"]+)"/)?.[1] ?? geneId;
      assert.ok(!transcripts.has(id), id);
      transcripts.set(id, { chr, start: +start, end: +end, strand, symbol, geneId, exons: [], coding: null });
    } else if (type === "exon") {
      transcripts.get(id).exons.push([+start, +end]);
    } else {
      // The displayed coding span includes the stop codon on either strand.
      const tx = transcripts.get(id);
      const [left, right] = tx.coding ?? [Infinity, 0];
      tx.coding = [Math.min(left, +start), Math.max(right, +end)];
    }
  }
  // Minus-strand exons in these files run in transcript order.
  for (const tx of transcripts.values()) tx.exons.sort(([a], [b]) => a - b);
  return transcripts;
}

function checkTrack(zip, transcripts, example) {
  const lines = suffix => gunzipSync(zip["track-001.refbed.gz" + suffix]).toString().trimEnd().split("\n");
  const seen = new Set();
  for (const row of lines("")) {
    const [chr, left, right, cdsLeft, cdsRight, strand, symbol, id, , starts, ends, info] = row.split("\t");
    const [, geneId] = /^Gene ID:(\S+)/.exec(info);
    const last = ends.split(",").map(Number);
    const exons = starts.split(",").map((first, i) => [+first + 1, last[i]]);
    const coding = cdsLeft === cdsRight ? null : [+cdsLeft + 1, +cdsRight];
    if (!coding) assert.equal(cdsLeft, left, id);
    assert.equal(exons.length, last.length, id);
    assert.ok(!seen.has(id), id);
    seen.add(id);
    assert.deepEqual({ chr, start: +left + 1, end: +right, strand, symbol, geneId, exons, coding },
      transcripts.get(id), id);
  }
  assert.equal(seen.size, transcripts.size);

  const names = lines(".names.tsv.gz");
  assert.equal(names.length, example.loci);
  for (const row of names) {
    const [symbol, chr, left, right, strand, geneId, list] = row.split("\t");
    const ids = list.split(",");
    const group = ids.map(id => {
      assert.ok(seen.delete(id), "Missing or duplicate transcript " + id);
      const tx = transcripts.get(id);
      assert.deepEqual([symbol, geneId, chr, strand], [tx.symbol, tx.geneId, tx.chr, tx.strand], id);
      return tx;
    });
    assert.equal(+left + 1, Math.min(...group.map(t => t.start)));
    assert.equal(+right, Math.max(...group.map(t => t.end)));
    if (geneId === example.geneId) assert.deepEqual(ids.sort(), [...example.isoforms].sort());
  }
  assert.equal(seen.size, 0, "Some transcripts are absent from the name index");
}

for (const example of examples) {
  const { id, region, symbol, geneId, isoforms, dnaRegion, dna, sequences, bases } = example;
  test(id + " reproduces the source DNA, gene models and search results", () => {
    const { downloads: files, ...record } = manifest.find(entry => entry.id === id);
    assert.deepEqual(record, example);
    const inputs = readZip(id + "-inputs.zip", files);
    const zip = readZip(id + ".eg3.zip", files);
    assert.deepEqual(JSON.parse(strFromU8(inputs["source.json"])), example);
    for (const [ext, source] of Object.entries(example.sources)) {
      assert.equal(digest(inputs[id + "." + ext]), source.inputSha256);
    }
    const genome = JSON.parse(strFromU8(zip["genome.json"]));
    assert.equal(genome.id, id);
    assert.equal(JSON.parse(strFromU8(zip["project.json"])).region, region);

    const fasta = inputs[id + ".fa"];
    assert.equal(Buffer.compare(zip["reference.fa"], fasta), 0);
    const contigs = new Map(strFromU8(fasta).trim().slice(1).split("\n>").map(record => {
      const [header, ...lines] = record.split("\n");
      return [header.split(" ")[0], lines.join("")];
    }));
    assert.deepEqual(genome.chromosomes, [...contigs].map(([name, seq]) => ({ name, length: seq.length })));
    assert.equal(contigs.size, sequences);
    assert.equal(genome.chromosomes.reduce((n, chr) => n + chr.length, 0), bases);
    const [, chr, start, end] = /^([^:]+):(\d+)-(\d+)$/.exec(dnaRegion);
    assert.equal(contigs.get(chr).slice(start - 1, +end), dna);
    assert.equal(dna.length, end - start + 1);

    const transcripts = readGtf(inputs[id + ".gtf"]);
    assert.equal(transcripts.size, example.transcripts);
    const exonCount = [...transcripts.values()].reduce((n, tx) => n + tx.exons.length, 0);
    checkTrack(zip, transcripts, example);
    for (const tx of isoforms) {
      assert.equal(transcripts.get(tx).symbol, symbol);
      assert.equal(transcripts.get(tx).geneId, geneId);
    }
    if (id === "fly-4-115") {
      assert.equal(exonCount, 3733);
      const longer = transcripts.get("FBtr0100396").exons;
      const shorter = transcripts.get("FBtr0089236").exons;
      assert.equal(shorter.length, 8);
      assert.deepEqual(longer, [shorter[0], [707492, 707671], ...shorter.slice(1)]);
    }
    if (id === "yeast-r64-115") {
      assert.equal(exonCount, 7507);
      const gal10 = transcripts.get("YBR019C_mRNA"), gal1 = transcripts.get("YBR020W_mRNA");
      assert.deepEqual([gal10.symbol, gal10.chr, gal10.strand], ["GAL10", "II", "-"]);
      assert.deepEqual([gal1.symbol, gal1.chr, gal1.strand], ["GAL1", "II", "+"]);
      assert.equal(gal1.start - gal10.end - 1, 668);
    }
  });
}
