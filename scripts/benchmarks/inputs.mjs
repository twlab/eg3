import { createHash } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { resolve } from "node:path";

// All benchmark inputs are synthetic. Use a new directory per run and keep
// generation, disk writes and hashing outside the browser timing intervals.
async function materialize(dir, name, chunks) {
  await mkdir(dir, { recursive: true });
  const path = resolve(dir, name);
  const file = await open(path, "wx");
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for (const data of chunks) {
      await file.writeFile(data);
      hash.update(data);
      bytes += Buffer.byteLength(data);
    }
  } finally {
    await file.close();
  }
  return { path, bytes, sha256: hash.digest("hex") };
}

// Repeat a fixed 1 Mb motif so a 3 Gb test writes real FASTA data with bounded
// memory. Neither the sequence composition nor the gene spacing models a species.
const width = 80;
const header = ">chrDemo\n";
const motif = Buffer.alloc(1_000_000);
let seed = 1404;
for (let i = 0; i < motif.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  motif[i] = "ACGT".charCodeAt(seed >>> 30);
}

// The expected sequence is indexed by 1-based base position, independently
// of how FASTA line wrapping and byte offsets are handled by EG3.
export function expectedBases(start, length) {
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(length) ||
      length < 0 || !Number.isSafeInteger(start - 1 + length)) {
    throw new RangeError("Expected a 1-based start and a nonnegative length.");
  }
  let offset = (start - 1) % motif.length;
  let result = "";
  while (length > 0) {
    const n = Math.min(length, motif.length - offset);
    result += motif.toString("ascii", offset, offset + n);
    offset = 0;
    length -= n;
  }
  return result;
}

function* fastaChunks(bases) {
  yield header;
  const block = Buffer.alloc(motif.length + motif.length / width, 10);
  for (let i = 0; i < motif.length; i += width) {
    motif.copy(block, i + i / width, i, i + width);
  }
  while (bases >= motif.length) {
    yield block;
    bases -= motif.length;
  }
  if (bases) {
    yield block.subarray(0, bases + Math.floor(bases / width));
    if (bases % width) yield "\n";
  }
}

export async function makeReference(dir, bases) {
  if (!Number.isSafeInteger(bases) || bases < 1 || bases > 3_000_000_000) {
    throw new RangeError("Reference size must be an integer from 1 to 3,000,000,000 bases.");
  }
  const name = `reference-${bases}.fa`;
  const data = await materialize(dir, name, fastaChunks(bases));
  const line = Math.min(bases, width);
  const index = await materialize(dir, name + ".fai", [
    `chrDemo\t${bases}\t${header.length}\t${line}\t${line + 1}\n`,
  ]);
  return {
    fasta: data.path, fai: index.path, bases,
    bytes: data.bytes, sha256: data.sha256, faiBytes: index.bytes, faiSha256: index.sha256,
  };
}

export function geneSymbol(n) {
  return "DEMO" + String(n).padStart(6, "0");
}

// Two noncoding transcripts share their outer exons. T2 skips the middle
// exon. Coordinates in the GTF are 1-based and inclusive. Batch disk writes.
function* annotationChunks(genes) {
  let text = "";
  for (let n = 1; n <= genes; n++) {
    const symbol = geneSymbol(n);
    const offset = (n - 1) * 1000;
    for (const isoform of [1, 2]) {
      const attrs = `gene_id "${symbol}_G"; transcript_id "${symbol}_T${isoform}"; gene_name "${symbol}";`;
      const row = (kind, start, end) =>
        `chrDemo\tExample\t${kind}\t${offset + start}\t${offset + end}\t.\t+\t.\t${attrs}\n`;
      text += row("transcript", 101, 900) + row("exon", 101, 250);
      if (isoform === 1) text += row("exon", 401, 500);
      text += row("exon", 751, 900);
    }
    if (text.length >= 1024 * 1024) {
      yield text;
      text = "";
    }
  }
  if (text) yield text;
}

export async function makeAnnotation(dir, genes) {
  if (!Number.isSafeInteger(genes) || genes < 1 || genes > 50_000) {
    throw new RangeError("Gene count must be an integer from 1 to 50,000.");
  }
  const data = await materialize(dir, `annotation-${genes}.gtf`, annotationChunks(genes));
  return { gtf: data.path, genes, transcripts: 2 * genes, bytes: data.bytes, sha256: data.sha256 };
}
