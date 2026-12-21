import { FASTA_BASES, MAX_HEADER, type ByteSource, type Chromosomes, type Locus } from "./fastaBytes";
import { parseAssemblyText, type FaiEntry } from "../components/genome-hub/assemblyBuilder";

async function readText(file: ByteSource, start: number, end: number) {
  return new TextDecoder().decode(await file.read(start, Math.min(end, file.size)));
}

type Entry = FaiEntry & { headerStart: number; checked?: Promise<void> };
const NUCLEOTIDES = new RegExp("^[" + FASTA_BASES + "]+$", "i");

function mismatch(row: FaiEntry): never {
  throw new Error("The FASTA and index disagree at " + row.name + ". Check the file pair or regenerate the .fai index.");
}

// Coordinates are zero-based. Each completed line adds its LF or CRLF to
// the byte position. Calculate the last included base to avoid a trailing EOL.
function byteAt(row: FaiEntry, base: number) {
  return row.offset + base + Math.floor(base / row.bases) * (row.width - row.bases);
}

async function bases(file: ByteSource, row: FaiEntry, start: number, end: number) {
  const first = byteAt(row, start);
  const text = await readText(file, first, byteAt(row, end - 1) + 1);
  const sequence = text.replace(/\r?\n/g, (eol, i) => {
    if (eol.length !== row.width - row.bases || (first - row.offset + i) % row.width !== row.bases) mismatch(row);
    return "";
  });
  if (sequence.length !== end - start || !NUCLEOTIDES.test(sequence)) mismatch(row);
  return sequence;
}

async function checkEntry(file: ByteSource, row: Entry) {
  // A FASTA ID is the first word after '>'. The header can include a description.
  const header = await readText(file, row.headerStart, row.offset);
  if (row.headerStart && !/^\r?\n/.test(header)) mismatch(row);
  if (header.match(/^(?:\r?\n)*>[ \t]*(\S+)[^\r\n]*\r?\n$/)?.[1] !== row.name) mismatch(row);
  const end = byteAt(row, row.length - 1) + 1;
  const tail = await readText(file, end - 1, end + 2);
  const eol = row.width - row.bases === 2 ? "\r\n" : "\n";
  if (!NUCLEOTIDES.test(tail.charAt(0)) || (end < file.size && !tail.startsWith(eol, 1))) mismatch(row);
  if (row.bases < row.length) await bases(file, row, row.bases - 1, row.bases + 1);
}

function readIndex(indexText: string, chromosomes: Chromosomes, size: number) {
  const rows: Entry[] = [];
  const { format } = parseAssemblyText(indexText, row => rows.push({ headerStart: 0, ...row }));
  if (format !== "fai") throw new Error("Choose the five-column .fai index for this FASTA.");
  const lengths = new Map(chromosomes.map(c => [c.name, c.length]));
  if (chromosomes.length !== rows.length || rows.some(row => lengths.get(row.name) !== row.length)) {
    throw new Error("The .fai sequence names and lengths must match this assembly exactly.");
  }

  const index = new Map<string, Entry>();
  let end = 0;
  for (const row of rows.sort((a, b) => a.offset - b.offset)) {
    index.set(row.name, row);
    row.headerStart = end;
    const eol = row.width - row.bases;
    if (row.offset - end < row.name.length + 2 || row.offset - end > MAX_HEADER ||
        row.bases > row.length || eol > 2 || (row.bases < row.length && !eol)) mismatch(row);
    end = byteAt(row, row.length - 1) + 1;
    if (!Number.isSafeInteger(end) || end > size) mismatch(row);
  }
  const last = rows[rows.length - 1];
  if (end < size && size - end !== last.width - last.bases) mismatch(last);
  return { index, rows };
}

/** Index offsets refer to uncompressed bytes, regardless of storage. */
export async function createIndexedFasta(fasta: ByteSource, indexText: string, chromosomes: Chromosomes) {
  const magic = await fasta.read(0, Math.min(2, fasta.size));
  if (magic[0] === 0x1f && magic[1] === 0x8b) {
    throw new Error("Use an uncompressed FASTA or include the .gzi index for BGZF. Ordinary gzip is unsupported.");
  }
  const { index, rows } = readIndex(indexText, chromosomes, fasta.size);
  // For assemblies with many scaffolds, keep startup I/O independent of
  // scaffold count. Check any remaining headers on first access.
  function validate(row: Entry) {
    // Coalesce concurrent reads without caching transient network failures.
    return row.checked ??= checkEntry(fasta, row).catch(error => {
      row.checked = undefined;
      throw error;
    });
  }
  const samples = rows.length <= 8 ? rows : [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]];
  await Promise.all(samples.map(validate));

  return {
    async getData(loci: Locus[]) {
      if (loci.reduce((n, locus) => n + locus.end - locus.start, 0) > 1_000_000) {
        throw new Error("Zoom in to read a smaller sequence interval.");
      }
      return Promise.all(loci.map(async locus => {
        const { chr, start, end } = locus;
        const row = index.get(chr);
        if (!row || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
            start < 0 || end <= start || end > row.length) {
          throw new Error("The requested interval is outside this assembly.");
        }
        await validate(row);
        return bases(fasta, row, start, end);
      }));
    },
  };
}
