import { zipSync } from "fflate";
import { displayChrom } from "wuepgg3-track/src/geneSearch/sources";
import { createParser, type AnnotationRow } from "./parse";
import { pack } from "./pack";

export interface BuildInput {
  file: File;
  chromosomes: { name: string; length: number }[];
}

const maxLine = 1024 * 1024;
const tooLarge = "This annotation exceeds 2 GiB of text or 5 million lines. Split it by chromosome before converting.";

// Read incrementally. A large compressed annotation must not first expand
// into a single JavaScript string or an array of every line.
async function read(file: File, progress: (message: string) => void) {
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gzip = a === 31 && b === 139;
  const stream = gzip ? file.stream().pipeThrough(new DecompressionStream("gzip")) : file.stream();
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const parser = createParser();
  let bytes = 0;
  let lines = 0;
  let tail = "";
  function push(line: string) {
    if (line.length > maxLine) throw new Error("An annotation line exceeds 1 MiB.");
    if (++lines > 5_000_000) throw new Error(tooLarge);
    parser.push(line.endsWith("\r") ? line.slice(0, -1) : line);
    if (lines % 50000 === 0) progress("Read " + lines.toLocaleString() + " lines…");
  }
  try {
    while (true) {
      let text: string;
      let finished: boolean;
      try {
        const { value, done } = await reader.read();
        bytes += value?.length ?? 0;
        finished = done;
        text = tail + decoder.decode(value, { stream: !done });
      } catch {
        throw new Error("Cannot read this file. Choose a complete UTF-8 GTF or GFF3 file, optionally compressed with gzip.");
      }
      if (bytes > 2 ** 31) throw new Error(tooLarge);
      let start = 0;
      for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", start)) {
        push(text.slice(start, i));
        start = i + 1;
      }
      tail = text.slice(start);
      if (tail.length > maxLine) throw new Error("An annotation line exceeds 1 MiB.");
      if (finished) break;
    }
    if (tail) push(tail);
  } finally {
    void reader.cancel().catch(() => {});
  }
  progress("Checking transcripts and exons…");
  return parser.finish();
}

function checkAssembly(rows: AnnotationRow[], chromosomes: BuildInput["chromosomes"]) {
  const lengths = Object.fromEntries(chromosomes.map(c => [c.name, c.length]));
  const mapped = new Map<string, string>();
  const missing = new Set<string>();
  let issue = "";
  let first: AnnotationRow | undefined;
  let previewChrom = "";
  for (const row of rows) {
    const chr = displayChrom(row.chrom, lengths);
    if (!chr) {
      missing.add(row.chrom);
      continue;
    }
    if (mapped.has(chr) && mapped.get(chr) !== row.chrom) {
      issue ||= "Multiple sequence names match " + chr + ". Use consistent names before adding this track.";
    }
    mapped.set(chr, row.chrom);
    if (row.end > lengths[chr]) {
      issue ||= row.transcript + " extends past the end of " + chr + ". Check the assembly version.";
    }
    if (!first) { first = row; previewChrom = chr; }
  }
  const warnings: string[] = [];
  if (!first) issue = "No sequence names match this assembly. Check the genome and annotation files.";
  else if (missing.size) {
    const names = [...missing].slice(0, 3).join(", ") + (missing.size > 3 ? "…" : "");
    const count = missing.size === 1 ? "1 unmatched sequence" : missing.size.toLocaleString() + " unmatched sequences";
    warnings.push("The annotation includes " + count + " (" + names + ") outside this assembly.");
  }
  const preview = first ?? rows[0];
  return { issue, warnings, preview, previewChrom, sequences: mapped.size + missing.size };
}

export async function buildAnnotation({ file, chromosomes }: BuildInput, progress: (message: string) => void) {
  const { rows, format, warnings } = await read(file, progress);
  if (!rows.length) throw new Error("No transcripts with exons found.");
  const check = checkAssembly(rows, chromosomes);
  progress("Building the refBed track and both indexes…");
  const { data, tabix, names, loci } = pack(rows);
  // Never use untrusted path components as archive entries.
  const stem = file.name.replace(/\.gz$/i, "").replace(/\.(gtf|gff3?)$/i, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^[._-]+/, "").slice(0, 120) || "genes";
  const base = stem + ".refbed.gz";
  const entries = { [base]: data, [base + ".tbi"]: tabix, [base + ".names.tsv.gz"]: names };
  const files = Object.entries(entries).map(([name, bytes]) => new File([bytes], name));
  // All three members are already compressed.
  const archive = new File([zipSync(entries, { level: 0 })], stem + ".refbed.zip", { type: "application/zip" });
  return {
    ...check, warnings: [...check.warnings, ...warnings], files, archive,
    format, transcripts: rows.length, loci,
  };
}

export type AnnotationResult = Awaited<ReturnType<typeof buildAnnotation>>;
export type BuildMessage = { status: string } | { error: string } | { result: AnnotationResult };
