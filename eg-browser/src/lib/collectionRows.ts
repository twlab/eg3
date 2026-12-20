export interface CollectionRow {
  accession: string;
  sample: string;
  assay: string;
  target: string;
  replicate: string;
  output: string;
  lab: string;
  experiment: string;
  dataset: string;
  url: string;
  type: "bigwig" | "hic" | "bigbed" | "bed";
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_ROWS = 100_000;

function fields(row: unknown, width: number, message: string): string[] {
  if (!Array.isArray(row) || row.length !== width) throw new Error(message);
  return row.map(value => {
    if (typeof value !== "string" || value.length > 1024 || /\p{Cc}/u.test(value)) {
      throw new Error(message);
    }
    return value.trim();
  });
}

// IGV's update4DN.py writes literal tab-separated fields. Quotes can be part
// of a biosource name, and the unused trailing columns may be empty.
const FOUR_DN_HEADER = [
  "url", "Project", "Assembly", "Type", "Biosource", "Assay", "Replicate",
  "Dataset", "Description", "Lab", "Publications", "Accession", "Experiment",
  "name", "color", "altColor",
];
const FOUR_DN_BASE = "https://4dn-open-data-public.s3.amazonaws.com/fourfront-webprod/wfoutput/";
const FOUR_DN_OUTPUTS = new Map<string, { type: CollectionRow["type"]; suffix: string }>([
  ["contact matrix", { type: "hic", suffix: ".hic" }],
  ["boundaries", { type: "bed", suffix: ".bed.gz" }],
  ["compartments", { type: "bigwig", suffix: ".bw" }],
  ["insulation score-diamond", { type: "bigwig", suffix: ".bw" }],
]);

export function parse4dn(text: string, assembly: string): CollectionRow[] {
  const [header, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/, MAX_ROWS + 3);
  if (!assembly || header !== FOUR_DN_HEADER.join("\t")) {
    throw new Error("Invalid 4DN catalog header.");
  }
  if (lines[lines.length - 1] === "") lines.pop();
  if (!lines.length || lines.length > MAX_ROWS) throw new Error("Invalid 4DN catalog size.");
  const seen = new Set<string>();
  return lines.map((line, i) => {
    const message = "Invalid 4DN catalog row " + (i + 2) + ".";
    const [url, , genome, output, sample, assay, replicate, dataset, , lab, , accession, rawExperiment] =
      fields(line.split("\t", FOUR_DN_HEADER.length + 1), FOUR_DN_HEADER.length, message);
    // In the IGV snapshot, slicing /experiment-set-replicates/ drops the
    // initial 4. Restore only this exact, unambiguous accession pattern.
    const experiment = /^DNES[A-Z0-9]{7}$/.test(rawExperiment) ? "4" + rawExperiment : rawExperiment;
    const file = FOUR_DN_OUTPUTS.get(output);
    const directory = url.slice(FOUR_DN_BASE.length, FOUR_DN_BASE.length + 36);
    if (genome !== assembly || !file || !/^4DNFI[A-Z0-9]{7}$/.test(accession) ||
        (experiment && !/^4DNES[A-Z0-9]{7}$/.test(experiment)) || seen.has(accession) ||
        !UUID.test(directory) || url !== FOUR_DN_BASE + directory + "/" + accession + file.suffix) {
      throw new Error(message);
    }
    seen.add(accession);
    return { accession, sample, assay, target: "", replicate, output, lab, experiment, dataset, url, type: file.type };
  });
}

function validPath(path: string) {
  const date = path.slice(0, 10);
  if (!/^\d{4}\/\d{2}\/\d{2}$/.test(date) || path[10] !== "/" || !UUID.test(path.slice(11))) return false;
  const iso = date.replace(/\//g, "-");
  const time = Date.parse(iso);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(iso);
}

const ENCODE_CATEGORIES = new Map<string, { type: CollectionRow["type"]; format: string }>([
  ["chip", { type: "bigwig", format: "bigWig" }],
  ["signals", { type: "bigwig", format: "bigWig" }],
  ["hic", { type: "hic", format: "hic" }],
  ["other", { type: "bigbed", format: "bigBed" }],
]);

export function parseEncode(text: string, genome: string, category: string): CollectionRow[] {
  const file = ENCODE_CATEGORIES.get(category);
  let catalog: { genome?: unknown; category?: unknown; rows?: unknown } | null;
  try {
    catalog = JSON.parse(text);
  } catch {
    throw new Error("Invalid ENCODE catalog JSON.");
  }
  if (!genome || !file || catalog?.genome !== genome || catalog?.category !== category ||
      !Array.isArray(catalog.rows) || !catalog.rows.length || catalog.rows.length > MAX_ROWS) {
    throw new Error("Invalid ENCODE catalog for this genome and category.");
  }
  const { type, format } = file;
  const seen = new Set<string>();
  return catalog.rows.map((row: unknown, i: number) => {
    const message = "Invalid ENCODE catalog row " + (i + 1) + ".";
    const [accession, sample, assay, target, bio, tech, output, fileFormat, lab, experiment, path] =
      fields(row, 11, message);
    if (fileFormat !== format || !/^ENCFF[A-Z0-9]{6}$/.test(accession) ||
        (experiment && !/^ENCSR[A-Z0-9]{6}$/.test(experiment)) || seen.has(accession) || !validPath(path)) {
      throw new Error(message);
    }
    seen.add(accession);
    const url = "https://encode-public.s3.amazonaws.com/" + path + "/" + accession + "." + format;
    const replicate = [bio && "Bio " + bio, tech && "Tech " + tech].filter(Boolean).join(" · ");
    return { accession, sample, assay, target, replicate, output, lab, experiment, dataset: "", url, type };
  });
}
