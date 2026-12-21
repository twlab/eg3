import type { IGenome, SequenceSource } from "wuepgg3-track/src/types";
import { SequenceData } from "wuepgg3-track/src/models/SequenceData";
import { parseAssemblyText, type FaiEntry } from "../components/genome-hub/assemblyBuilder";

export interface LocalFasta extends SequenceSource {
  readonly filename: string;
}

type Entry = FaiEntry & { headerStart: number; checked?: Promise<void> };
const NUCLEOTIDES = /^[ACGTURYSWKMBDHVNX.-]+$/i;
const MAX_HEADER = 64 * 1024;

function mismatch(row: FaiEntry): never {
  throw new Error("The FASTA and index disagree at " + row.name + ". Check the file pair or regenerate the .fai index.");
}

// Coordinates are zero-based. Each completed line adds its LF or CRLF to
// the byte position. Calculate the last included base to avoid a trailing EOL.
function byteAt(row: FaiEntry, base: number) {
  return row.offset + base + Math.floor(base / row.bases) * (row.width - row.bases);
}

async function bases(file: File, row: FaiEntry, start: number, end: number) {
  const first = byteAt(row, start);
  const text = await file.slice(first, byteAt(row, end - 1) + 1).text();
  const sequence = text.replace(/\r?\n/g, (eol, i) => {
    if (eol.length !== row.width - row.bases || (first - row.offset + i) % row.width !== row.bases) mismatch(row);
    return "";
  });
  if (sequence.length !== end - start || !NUCLEOTIDES.test(sequence)) mismatch(row);
  return sequence;
}

async function checkEntry(file: File, row: Entry) {
  // A FASTA ID is the first word after '>'. The header can include a description.
  const header = await file.slice(row.headerStart, row.offset).text();
  if (row.headerStart && !/^\r?\n/.test(header)) mismatch(row);
  if (header.match(/^(?:\r?\n)*>[ \t]*(\S+)[^\r\n]*\r?\n$/)?.[1] !== row.name) mismatch(row);
  const end = byteAt(row, row.length - 1) + 1;
  const tail = await file.slice(end - 1, end + 2).text();
  const eol = row.width - row.bases === 2 ? "\r\n" : "\n";
  if (!NUCLEOTIDES.test(tail.charAt(0)) || (end < file.size && !tail.startsWith(eol, 1))) mismatch(row);
  if (row.bases < row.length) await bases(file, row, row.bases - 1, row.bases + 1);
}

function readIndex(indexText: string, chromosomes: IGenome["chromosomes"], size: number) {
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

/** Read uncompressed local FASTA without retaining bases or an object URL. */
export async function createLocalFasta(
  fasta: File, indexText: string, chromosomes: IGenome["chromosomes"],
): Promise<LocalFasta> {
  const magic = new Uint8Array(await fasta.slice(0, 2).arrayBuffer());
  if (magic[0] === 0x1f && magic[1] === 0x8b) {
    throw new Error("Choose an uncompressed FASTA file and its matching .fai index.");
  }
  const { index, rows } = readIndex(indexText, chromosomes, fasta.size);
  // For assemblies with many scaffolds, keep startup I/O independent of
  // scaffold count. Check any remaining headers on first access.
  function validate(row: Entry) {
    return row.checked ??= checkEntry(fasta, row);
  }
  const samples = rows.length <= 8 ? rows : [rows[0], rows[Math.floor(rows.length / 2)], rows[rows.length - 1]];
  await Promise.all(samples.map(validate));

  return {
    filename: fasta.name,
    async getData(region) {
      const loci = region.getGenomeIntervals();
      if (loci.reduce((n, locus) => n + locus.getLength(), 0) > 1_000_000) {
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
        return new SequenceData(locus, await bases(fasta, row, start, end));
      }));
    },
  };
}
