import { csvParseRows, tsvParseRows } from "d3";
import { reserved } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { batchTracks } from "./batch";
import type { HubRow } from "./hub";

const MAX_ROWS = 5000;
const MAX_COLUMNS = 100;
const sizeHint = "Choose up to 5,000 track rows and 100 columns.";

export async function readTextTable(file: File, delimiter?: "," | "\t") {
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Save the table as UTF-8 CSV or TSV before importing.");
  }
  return parseText(text, delimiter);
}

// Use the row API so duplicate headers survive for explicit mapping. D3
// decodes escaped quotes and embedded newlines but accepts an unclosed field,
// which would silently absorb later tracks. Check the boundaries first.
export function parseText(text: string, delimiter?: "," | "\t"): string[][] {
  if (text.length > 8 * 1024 * 1024 || new Blob([text]).size > 8 * 1024 * 1024) {
    throw new Error("Choose a spreadsheet up to 8 MiB.");
  }
  const source = text.replace(/^\uFEFF/, "").replace(/^[\r\n]+/, "");
  if (source.includes("\0")) throw new Error("Choose a UTF-8 CSV or TSV file.");
  let row = 1, width = 1, start = 0;
  for (let i = 0; i < source.length; i++) {
    if (i === start && source[i] === '"') {
      do {
        i = source.indexOf('"', i + 1);
        if (i === -1) throw new Error("Row " + row + " has an unclosed quoted field.");
        i++;
      } while (source[i] === '"');
      if (i === source.length) break;
      if (source[i] !== "\r" && source[i] !== "\n" && source[i] !== delimiter &&
          (delimiter || (source[i] !== "," && source[i] !== "\t"))) {
        throw new Error("Row " + row + " has unexpected text after a closing quote.");
      }
    }
    const char = source[i];
    if (char === "\r" || char === "\n") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      if (++row > MAX_ROWS + 1 && i + 1 < source.length) throw new Error(sizeHint);
      width = 1;
      start = i + 1;
      delimiter ??= ","; // single-column header
    } else if (char === "," || char === "\t") {
      delimiter ??= char;
      if (char !== delimiter) continue;
      if (++width > MAX_COLUMNS) throw new Error(sizeHint);
      start = i + 1;
    }
  }
  return delimiter === "\t" ? tsvParseRows(source) : csvParseRows(source);
}

export const columns: Record<string, string> = {
  ignore: "Ignore",
  url: "File URL",
  type: "Track type",
  name: "Track name",
  label: "Track label",
  color: "Color",
  height: "Height",
  showOnHubLoad: "Show on hub load",
  flip: "Flip vertically",
  indexUrl: "Index URL",
  searchIndex: "Gene search index URL",
  searchTrix: "Trix URL (.ix)",
  searchTrixIndex: "Trix index URL (.ixx)",
  querygenome: "Query assembly",
  genome: "Assembly",
  Sample: "Sample",
  Assay: "Assay",
  metadata: "Metadata (use header)",
};

const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s._()-]/g, "");
const aliases = new Map<string, string>();
for (const [id, label] of Object.entries(columns)) {
  if (id !== "metadata") {
    aliases.set(normalize(id), id);
    aliases.set(normalize(label), id);
  }
}
for (const [id, alternatives] of Object.entries({
  url: ["trackUrl", "dataUrl", "bigDataUrl"],
  type: ["filetype", "format"],
  label: ["displayName", "options.label"],
  color: ["colour", "options.color", "trackColor"],
  height: ["options.height", "height (px)", "trackHeight"],
  showOnHubLoad: ["show", "visible", "showOnLoad"],
  flip: ["options.flip", "flipVertical"],
  indexUrl: ["index", "tbi", "bai", "csi", "tabixUrl"],
  searchIndex: ["options.searchIndex", "nameIndex", "nameIndexUrl", "searchIndexUrl"],
  searchTrix: ["options.searchTrix", "ix", "ixUrl", "trixUrl"],
  searchTrixIndex: ["options.searchTrixIndex", "ixx", "ixxUrl", "trixIndexUrl"],
  genome: ["metadata.genome", "genomeId", "assemblyId"],
  metadata: ["Tissue", "Cell type", "Biosample", "Target", "Replicate"],
})) {
  for (const header of alternatives) aliases.set(normalize(header), id);
}

const prefix = /^metadata[.:]\s*/i;

// No implicit pass-through of arbitrary spreadsheet columns.
export function suggestColumns(headers: string[]): string[] {
  return headers.map(header => aliases.get(normalize(header)) ||
    (prefix.test(header.trim()) ? "metadata" : "ignore"));
}

function flag(value: string) {
  if (/^(true|yes|y|t|on|1)$/i.test(value)) return true;
  if (/^(false|no|n|f|off|0)$/i.test(value)) return false;
}

export function sheetTracks(matrix: string[][], mapping: string[], genome: string) {
  const tracks: HubRow[] = [];
  const errors: string[] = [];
  const headers = matrix[0] ?? [];
  if (matrix.length > MAX_ROWS + 1 || matrix.some(row => row.length > MAX_COLUMNS)) {
    return { tracks, errors: [sizeHint] };
  }
  if (mapping.length !== headers.length) errors.push("Choose a mapping for each column.");
  if (!mapping.includes("url")) errors.push("Map a column to File URL.");

  const seen = new Set<string>();
  const keys = mapping.map((id, i) => {
    if (id === "ignore") return "";
    if (!Object.prototype.hasOwnProperty.call(columns, id)) errors.push("Check the mapping for column " + (i + 1) + ".");
    const term = id === "metadata" ? headers[i]?.trim().replace(prefix, "") : id;
    const metadata = id === "metadata" || id === "Sample" || id === "Assay";
    if (!term || term.length > 128 || (metadata && (reserved(term) || /^(genome|track type)$/i.test(term)))) {
      errors.push("Choose a valid metadata header for column " + (i + 1) + ".");
      return "";
    }
    const key = metadata ? "metadata." + term.toLowerCase() : id;
    if (seen.has(key)) errors.push("Map only one column to " + (metadata ? term : columns[id]) + ".");
    seen.add(key);
    return metadata ? term : "";
  });
  if (errors.length) return { tracks, errors };

  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (row.every(cell => !cell.trim())) continue;
    const previousErrors = errors.length;
    const report = (message: string) => errors.push("Row " + (i + 1) + " — " + message);
    if (row.length !== headers.length) {
      report("Expected " + headers.length + " columns, found " + row.length + ".");
      continue;
    }
    const fields: [string, string][] = [];
    const data: Record<string, string> = Object.create(null);
    mapping.forEach((id, j) => {
      const value = row[j]?.trim();
      if (!value || id === "ignore") return;
      if (keys[j]) fields.push([keys[j], value]);
      else data[id] = value;
    });

    const { url, showOnHubLoad, flip, genome: assembly } = data;
    if (!url || !/^https?:\/\//i.test(url)) {
      report("Enter a full HTTP or HTTPS file URL.");
      continue;
    }
    const [file] = batchTracks([url], false).tracks;
    if (!file) {
      report("Put the data file in File URL and use a separate column for its index.");
      continue;
    }
    if (assembly && assembly !== genome) report("The assembly must match " + genome + ".");
    const show = flag(showOnHubLoad);
    const flipped = flag(flip);
    if (showOnHubLoad && show === undefined) report("Use yes or no for Show on hub load.");
    if (flip && flipped === undefined) report("Use yes or no for Flip vertically.");

    const trix = data.searchTrix || data.searchTrixIndex;
    let type = data.type?.toLowerCase() || file.type;
    if (!type && data.searchIndex) type = "refbed";
    if (trix && (!type || (!data.type && type === "bigbed"))) type = "biggenepred";
    if (data.searchIndex && type !== "refbed") report("A gene name index requires refBed.");
    if (trix && type !== "biggenepred") report("Trix requires bigGenePred.");
    if (data.searchTrixIndex && !data.searchTrix) report("Provide a matching .ix file for this .ixx index.");
    if (previousErrors !== errors.length) continue;
    tracks.push({
      url, type, name: data.name || file.name, label: data.label, color: data.color, height: data.height,
      show, flip: flipped, indexUrl: data.indexUrl, querygenome: data.querygenome,
      searchIndex: data.searchIndex, searchTrix: data.searchTrix, searchTrixIndex: data.searchTrixIndex, fields,
    });
  }
  if (!tracks.length && !errors.length) errors.push("Include at least one track below the header.");
  return { tracks, errors };
}
