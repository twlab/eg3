import { fastaFiles } from "@/lib/fastaBytes";
import type { IGenome } from "wuepgg3-track";
import { isSiteAssemblyId, validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";

const annotationName = /\.(?:gtf|gff3?)(?:\.gz)?$/i;

// Identify the annotation before deciding whether a single FASTA needs
// indexing. File pickers and drag-and-drop do not guarantee selection order.
export function assemblyFiles(files: File[]) {
  const annotations = files.filter(file => annotationName.test(file.name));
  if (annotations.length > 1) throw new Error("Choose one GTF or GFF3. Add more later in Tracks → Build Gene Track.");
  const annotation = annotations[0];
  const inputs = files.filter(file => file !== annotation);
  if (!inputs.length) throw new Error("Include a FASTA, .fai or chromosome sizes file with the annotation.");
  if (inputs.length === 1) return { data: inputs[0], annotation, reference: undefined };
  const local = fastaFiles(inputs);
  if (!local?.index) throw new Error("Choose one FASTA and its .fai. For BGZF, include the .gzi too.");
  return { data: local.index, annotation, reference: local };
}

type Chromosomes = IGenome["chromosomes"];
type Format = "sizes" | "fai";

function unsigned(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
}

export type FaiEntry = { name: string; length: number; offset: number; bases: number; width: number };

export function parseAssemblyText(text: string, onFaiEntry?: (row: FaiEntry) => void): {
  format: Format;
  chromosomes: Chromosomes;
  total: number;
} {
  const chromosomes: Chromosomes = [];
  const names = new Set<string>();
  let total = 0;
  let format: Format | undefined;

  for (const [i, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    // A leading # can be part of a sequence ID, including in a FASTA index.
    if (!line || (line.startsWith("#") && !/^#\S*\s+\d/.test(line))) continue;
    const where = "Line " + (i + 1) + ": ";
    if (line.startsWith(">")) {
      throw new Error(where + "Choose the plain FASTA file to build its index, or paste the .fai for chromosome sizes.");
    }

    // When tabs are present, preserve empty fields to catch incomplete indexes.
    const fields = raw.includes("\t") ? raw.split("\t").map(s => s.trim()) : line.split(/ +/);
    const kind = fields.length === 2 ? "sizes" : fields.length === 5 ? "fai" : null;
    if (!kind || (format && format !== kind)) {
      throw new Error(where + "Use two columns for chromosome sizes or five for a FASTA index throughout the file.");
    }
    format = kind;
    const [name, size, offset, bases, width] = fields;
    if (!validChromosomeName(name)) {
      throw new Error(where + "Use a non-reserved sequence name without spaces, colons or control characters.");
    }
    if (names.has(name)) throw new Error(where + "Duplicate sequence name " + name + ".");
    if (!unsigned(size) || Number(size) < 1) {
      throw new Error(where + "Use a whole number from 1 to 9,007,199,254,740,991 for the sequence length.");
    }
    // Keep byte offsets out of the saved assembly. Only the sequence reader requests them.
    if (kind === "fai" && (!unsigned(offset) || !unsigned(bases) || !unsigned(width) ||
        Number(bases) < 1 || Number(width) < Number(bases))) {
      throw new Error(where + "Check the FASTA index offset, bases per line and bytes per line.");
    }
    const length = Number(size);
    total += length;
    if (!Number.isSafeInteger(total)) {
      throw new Error(where + "The combined sequence length exceeds the supported coordinate range.");
    }
    names.add(name);
    chromosomes.push({ name, length });
    if (kind === "fai") {
      onFaiEntry?.({ name, length, offset: Number(offset), bases: Number(bases), width: Number(width) });
    }
  }
  if (!format) throw new Error("Provide at least one sequence name and length.");
  return { format, chromosomes, total };
}

export function suggestAssemblyId(filename: string): string {
  const stem = filename.trim()
    .replace(/\.(?:txt|tsv)$/i, "")
    .replace(/(?:^|\.)(?:(?:chrom\.)?sizes|(?:(?:fa|fasta|fna)(?:\.(?:gz|bgz|bgzf))?\.)?fai)$/i, "")
    .replace(/[^A-Za-z0-9_.-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 128);
  return isSiteAssemblyId(stem) ? stem : "assembly";
}

function coordinate(label: string, value: string) {
  const text = value.trim();
  const n = Number(text.replace(/,/g, ""));
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text) || !Number.isSafeInteger(n) || n < 1) {
    throw new Error(label + " must be a whole number starting at 1. Use commas only between groups of three digits.");
  }
  return n;
}

/** Create an ordinary custom-genome JSON object from a parsed sequence list. */
export function buildAssembly(
  id: string, chromosomes: Chromosomes, chromosome: string, start: string, end: string,
): IGenome {
  id = id.trim();
  if (!isSiteAssemblyId(id)) {
    throw new Error("Choose an assembly ID of 1–128 characters starting with a letter or digit. Only letters, digits, dots, hyphens and underscores are allowed. Avoid reserved names such as “index”.");
  }
  const selected = chromosomes.find(c => c.name === chromosome);
  if (!selected) throw new Error("Choose a starting sequence from this assembly.");
  const first = coordinate("Start", start);
  const last = coordinate("End", end);
  if (first > last) throw new Error("End must be greater than or equal to start.");
  if (last > selected.length) throw new Error("End exceeds the length of " + chromosome + " (" + selected.length + " bp).");

  const ruler = { type: "ruler", name: "Ruler" };
  return {
    id, name: id, chromosomes,
    defaultRegion: chromosome + ":" + first + "-" + last,
    defaultTracks: [ruler],
    annotationTracks: { Ruler: [ruler] },
  };
}
