import { gzipSync } from "fflate";
import type { AnnotationRow } from "./parse";

const utf8 = new TextEncoder();
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

// BGZF is a sequence of gzip members. Add the BC subfield with the total
// compressed size minus one. Keep gzip's deflate payload, CRC32 and ISIZE.
function block(bytes: Uint8Array) {
  const gzip = gzipSync(bytes, { mtime: 0 });
  const result = new Uint8Array(gzip.length + 8);
  if (result.length > 65536) throw new Error("Compressed block exceeds the BGZF limit.");
  result.set([31, 139, 8, 4, 0, 0, 0, 0, 0, 255, 6, 0, 66, 67, 2, 0]);
  new DataView(result.buffer).setUint16(16, result.length - 1, true);
  result.set(gzip.subarray(10), 18);
  return result;
}

class Bgzf {
  // Leave enough room for gzip headers and incompressible data.
  private buffer = new Uint8Array(0xff00);
  private used = 0;
  private chunks: Uint8Array[] = [];
  private compressed = 0;

  get offset() {
    // Virtual offsets encode the compressed block start in the high bits
    // and the uncompressed position within that block in the low 16.
    return this.compressed * 65536 + this.used;
  }

  private flush() {
    const chunk = block(this.buffer.subarray(0, this.used));
    this.chunks.push(chunk);
    this.compressed += chunk.length;
    this.used = 0;
  }

  write(bytes: Uint8Array) {
    // A single transcript can span several blocks.
    for (let i = 0; i < bytes.length;) {
      const n = Math.min(this.buffer.length - this.used, bytes.length - i);
      this.buffer.set(bytes.subarray(i, i + n), this.used);
      this.used += n;
      i += n;
      if (this.used === this.buffer.length) this.flush();
    }
  }

  finish() {
    if (this.used) this.flush();
    this.flush(); // canonical empty BGZF member at EOF
    const output = new Uint8Array(this.compressed);
    let cursor = 0;
    for (const chunk of this.chunks) {
      output.set(chunk, cursor);
      cursor += chunk.length;
    }
    return output;
  }
}

// Pick a containing Tabix bin. If a row ends exactly at a bin edge,
// use its parent. The EG3 reader (@gmod/tabix 1.x) increments the query
// start when enumerating bins and would miss the final base otherwise.
// The BED coordinates, linear index and overlap test stay half-open.
function binFor(start: number, end: number) {
  for (let shift = 14, first = 4681; first; shift += 3, first >>= 3) {
    if ((start >> shift) === (end >> shift)) return first + (start >> shift);
  }
  return 0;
}

function coordinateFiles(rows: AnnotationRow[]) {
  const data = new Bgzf();
  const tbi = new Bgzf();
  const word = new Uint8Array(4);
  const view = new DataView(word.buffer);
  const u32 = (n: number) => {
    view.setUint32(0, n, true);
    tbi.write(word);
  };
  const u64 = (n: number) => {
    u32(n);
    u32(Math.floor(n / 2 ** 32));
  };

  const chromosomes = [...new Set(rows.map(row => row.chrom))];
  const names = utf8.encode(chromosomes.join("\0") + "\0");
  // TBI v1, BED preset, columns 1/2/3, # comments, no header lines.
  [0x01494254, chromosomes.length, 0x10000, 1, 2, 3, 35, 0, names.length].forEach(u32);
  tbi.write(names);

  let i = 0;
  let windows = 0;
  for (const chrom of chromosomes) {
    const bins = new Map<number, number[]>();
    const linear: number[] = [];
    const refStart = data.offset;
    const first = i;
    while (i < rows.length && rows[i].chrom === chrom) {
      const row = rows[i++];
      const before = data.offset;
      data.write(utf8.encode(row.line + "\n"));
      const bin = binFor(row.start, row.end);
      let chunks = bins.get(bin);
      if (!chunks) {
        chunks = [];
        bins.set(bin, chunks);
      }
      // Coalesce adjacent records assigned to the same bin.
      if (chunks[chunks.length - 1] === before) chunks[chunks.length - 1] = data.offset;
      else chunks.push(before, data.offset);

      // The first row reaching a 16 kb window is its earliest possible
      // overlap. Fill gaps with the next row's position.
      const last = (row.end - 1) >> 14;
      while (linear.length <= last) linear.push(before);
    }
    windows += linear.length;
    if (windows > 8 * 1024 * 1024) throw new Error("The Tabix linear index exceeds 64 MiB. Split the annotation by chromosome.");
    u32(bins.size + 1);
    for (const [bin, chunks] of bins) {
      u32(bin);
      u32(chunks.length / 2);
      chunks.forEach(u64);
    }
    // Per-reference metadata bin: virtual range, mapped and unmapped counts.
    u32(37450);
    u32(2);
    [refStart, data.offset, i - first, 0].forEach(u64);
    u32(linear.length);
    linear.forEach(u64);
  }
  u64(0); // no unplaced records
  return { data: data.finish(), tabix: tbi.finish() };
}

function nameFile(rows: AnnotationRow[]) {
  // Match scripts/build_refbed_index.py. Rows are already in genomic order,
  // so only the latest overlapping locus for each identity can grow.
  type Locus = Pick<AnnotationRow, "symbol" | "chrom" | "start" | "end" | "strand" | "geneId"> & { ids: Set<string> };
  const latest = new Map<string, Locus>();
  const loci: Locus[] = [];
  for (const { symbol, chrom, start, end, strand, geneId, transcript } of rows) {
    const key = [symbol, chrom, strand, geneId].join("\t");
    let locus = latest.get(key);
    if (!locus || start >= locus.end) {
      locus = { symbol, chrom, start, end, strand, geneId, ids: new Set() };
      latest.set(key, locus);
      loci.push(locus);
    }
    locus.end = Math.max(locus.end, end);
    if (transcript && transcript !== ".") locus.ids.add(transcript);
  }
  loci.sort((a, b) => compare(a.symbol.toLowerCase(), b.symbol.toLowerCase()) ||
    compare(a.symbol, b.symbol) || compare(a.chrom, b.chrom) || a.start - b.start || a.end - b.end ||
    compare(a.strand, b.strand) || compare(a.geneId, b.geneId));

  let terms = 0;
  let chars = 0;
  const lines = loci.map(({ symbol, chrom, start, end, strand, geneId, ids }) => {
    const transcripts = [...ids].sort().join(",");
    if (transcripts.length > 256 * 1024 || Math.max(symbol.length, chrom.length, geneId.length) > 1024) {
      throw new Error("Name index entry too large for " + symbol.slice(0, 80) + ".");
    }
    terms += 1 + Number(!!geneId) + ids.size;
    const line = [symbol, chrom, start, end, strand, geneId, transcripts].join("\t") + "\n";
    chars += line.length;
    if (terms > 1_500_000 || chars > 32 * 1024 * 1024) {
      throw new Error("The search index exceeds 32 MiB or 1,500,000 terms. Split the annotation into smaller tracks.");
    }
    return line;
  });
  const bytes = utf8.encode(lines.join(""));
  if (bytes.length > 32 * 1024 * 1024) throw new Error("The search index exceeds 32 MiB. Split the annotation into smaller tracks.");
  return { names: gzipSync(bytes, { mtime: 0 }), loci: loci.length };
}

export function pack(rows: AnnotationRow[]) {
  if (!rows.length) throw new Error("No transcripts to index.");
  for (const row of rows) {
    if (!Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) || row.start < 0 || row.start >= row.end) {
      throw new Error("Invalid transcript coordinates for " + row.transcript + ".");
    }
    if (row.end > 2 ** 29) {
      throw new Error(row.chrom + " has a transcript beyond 536,870,912 bp. This requires a CSI index instead of Tabix TBI.");
    }
    if (!row.symbol.trim() || !row.chrom || row.chrom.startsWith("#") || !/^[+.-]$/.test(row.strand) ||
        /[\r\n\0]/.test(row.line) || /\p{Cc}/u.test(row.symbol) || /[\s\p{Cc}]/u.test(row.chrom) ||
        /[,\s\p{Cc}]/u.test(row.geneId) || /[,\s\p{Cc}]/u.test(row.transcript)) {
      throw new Error("Invalid refBed name, identifier or strand for " + row.transcript + ".");
    }
  }
  const sorted = rows.slice().sort((a, b) => compare(a.chrom, b.chrom) || a.start - b.start ||
    a.end - b.end || compare(a.line, b.line));
  return { ...nameFile(sorted), ...coordinateFiles(sorted) };
}
