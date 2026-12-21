import { TabixIndexedFile } from "@gmod/tabix";
import type { GenericFilehandle } from "generic-filehandle";
import { Buffer } from "buffer";
import { gunzipSync } from "fflate";
import { NameIndex } from "wuepgg3-track/src/geneSearch/names";
import { fromLocus } from "wuepgg3-track/src/geneSearch/refBed";
import { displayChrom, type Match } from "wuepgg3-track/src/geneSearch/sources";

const MiB = 1024 * 1024;
const invalidTabix = "Invalid refBed Tabix index. Choose the matching .tbi file.";
const mismatch = "The refBed data and indexes do not match. Choose all three files from the same annotation.";

async function readNames(file: File) {
  // Match the local gene-search worker's input and expanded size limits.
  let remaining = 32 * MiB;
  if (file.size > remaining) throw new Error("The refBed search index exceeds 32 MiB.");
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const stream = a === 31 && b === 139 ? file.stream().pipeThrough(new DecompressionStream("gzip")) : file.stream();
  const limited = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      remaining -= chunk.length;
      if (remaining < 0) throw new Error("The refBed search index exceeds 32 MiB.");
      controller.enqueue(chunk);
    },
  }));
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await new Response(limited).arrayBuffer());
  new NameIndex(text); // Validate the headerless TSV and term limits with the search reader.
  return text;
}

// Validate each BGZF member with a fixed output buffer before the Tabix
// reader inflates it. A range read includes padding after the final block.
function* blocksOf(bytes: Uint8Array, last = bytes.length - 1) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const out = new Uint8Array(65537);
  for (let pos = 0, count = 0; pos <= last; count++) {
    const next = pos + view.getUint16(pos + 16, true) + 1;
    if (count >= 1024 || next > bytes.length || next < pos + 28 ||
        view.getUint32(pos + 12, true) !== 0x00024342) throw new Error(invalidTabix);
    const block = gunzipSync(bytes.subarray(pos, next), { out });
    if (block.length > 65536 || block.length !== view.getUint32(next - 4, true)) throw new Error(invalidTabix);
    yield block;
    pos = next;
  }
}

// The Tabix reader allocates arrays from counts in the index. Check that
// those counts fit the actual index before letting the reader allocate.
async function checkIndex(file: File) {
  if (!file.size || file.size > 32 * MiB) throw new Error(invalidTabix);
  const blocks: Uint8Array[] = [];
  for (const block of blocksOf(new Uint8Array(await file.arrayBuffer()))) {
    blocks.push(block.slice());
  }
  const index = new DataView(await new Blob(blocks).arrayBuffer());
  const refs = index.getUint32(4, true);
  let offset = 36 + index.getUint32(32, true);
  if (index.getUint32(0, true) !== 0x01494254 || !refs || refs > 500_000 || offset > index.byteLength) {
    throw new Error(invalidTabix);
  }
  for (let i = 0; i < refs; i++) {
    const bins = index.getUint32(offset, true);
    offset += 4;
    for (let j = 0; j < bins; j++) offset += 8 + index.getUint32(offset + 4, true) * 16;
    offset += 4 + index.getUint32(offset, true) * 8;
  }
  if (offset !== index.byteLength && offset + 8 !== index.byteLength) throw new Error(invalidTabix);
  return refs;
}

// Use only local byte ranges, including in workers without FileReader.
function local(file: File) {
  let remaining = 32 * MiB;
  return {
    async readFile() { return Buffer.from(await file.arrayBuffer()); },
    async read(buffer: Buffer, offset: number, length: number, position: number) {
      const bytes = new Uint8Array(await file.slice(position, position + length).arrayBuffer());
      // Tabix requests one full BGZF block beyond its final block start.
      for (const block of blocksOf(bytes, length - 65536)) {
        remaining -= block.length;
        if (remaining < 0) throw new Error(mismatch);
      }
      buffer.set(bytes, offset);
      return { bytesRead: bytes.length, buffer };
    },
  } as GenericFilehandle;
}

// Bound the sample before Tabix allocates a buffer from a virtual offset.
class SampleReader extends TabixIndexedFile {
  private budget = 8 * MiB;

  override async readChunk(...args: Parameters<TabixIndexedFile["readChunk"]>) {
    const size = args[0].fetchedSize();
    if (!(size >= 65536 && size <= this.budget)) throw new Error(mismatch);
    this.budget -= size;
    return super.readChunk(...args);
  }
}

export async function validateGene(files: File[], chromosomes: { name: string; length: number }[]): Promise<void> {
  const [data, index, names] = files;
  if (files.length !== 3 || !data?.size || !index?.size || !names?.size) throw new Error(mismatch);
  const tabix = new SampleReader({ filehandle: local(data), tbiFilehandle: local(index) });
  const refs = await checkIndex(index).catch(() => { throw new Error(invalidTabix); });
  const meta = await tabix.getMetadata().catch(() => { throw new Error(invalidTabix); });
  const { ref, start, end } = meta.columnNumbers;
  const contigs = new Set(meta.refIdToName);
  if (meta.coordinateType !== "zero-based-half-open" || meta.format !== "generic" ||
      ref !== 1 || start !== 2 || end !== 3 || contigs.size !== refs) throw new Error(invalidTabix);

  const text = await readNames(names).catch(() => { throw new Error("Invalid or oversized refBed search index."); });
  const lengths = Object.fromEntries(chromosomes.map(c => [c.name, c.length]));
  const mapped = new Map<string, string>();
  const source = { label: data.name, url: "", indexUrl: "", namesUrl: "" };
  const samples: { match: Match; ids: string }[] = [];
  for (const [line] of text.matchAll(/[^\n]+/g)) {
    const [symbol, chrom, a, b, strand, geneId, ids] = line.replace(/\r$/, "").split("\t");
    if (!contigs.has(chrom)) throw new Error(mismatch);
    const chr = displayChrom(chrom, lengths);
    if (!chr) continue; // The builder allows additional unplaced contigs.
    if (mapped.has(chr) && mapped.get(chr) !== chrom) throw new Error("Multiple sequence names match " + chr + ".");
    mapped.set(chr, chrom);
    if (+b > lengths[chr]) throw new Error("The annotation extends past the end of " + chr + ".");
    const hit = { symbol, chrom, start: +a, end: +b, strand, geneId, matched: symbol, rank: 0 };
    // Keep only the first and last matching loci for actual Tabix lookups.
    samples[Math.min(samples.length, 1)] = { match: { source, chr, hit }, ids };
  }
  if (!samples.length) throw new Error("No annotation sequence names match this assembly.");
  for (const { match, ids } of samples) {
    const { hit } = match;
    const transcripts = new Set(ids ? ids.split(",") : []);
    let left = Infinity, right = -Infinity;
    await tabix.getLines(hit.chrom, hit.start, hit.end, line => {
      const gene = fromLocus(line, match);
      if (!gene) return;
      if (gene.id && gene.id !== "." && !transcripts.has(gene.id)) throw new Error(mismatch);
      left = Math.min(left, gene.locus.start);
      right = Math.max(right, gene.locus.end);
    }).catch(() => { throw new Error(mismatch); });
    if (left !== hit.start || right !== hit.end) throw new Error(mismatch);
  }
}
