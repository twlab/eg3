import type { ITrackModel } from "wuepgg3-track";
import { readGenomeText } from "wuepgg3-track/src/genome-hub/catalog";

export type HprcReference = "hg38" | "t2t-chm13-v2.0";
export interface HprcTrack {
  layer: string;
  track: ITrackModel;
}

const kinds = {
  alignment: ["assembly", "genomealign"],
  genes: ["annotation", "refbed"],
  "methylation-ont": ["methylation", "modbed"],
  "methylation-pacbio": ["methylation", "methylc"],
  expression: ["expression", "bigwig"],
  accessibility: ["chromatin_accessibility", "bigwig"],
  hic: ["chromatin_conformation", "hic"],
} as const;

type Row = Pick<ITrackModel, "type" | "url" | "querygenome"> & {
  coordinate: string;
  metadata?: { genome?: string };
};

const columns = "sample_id\tdata_type\tsize_bytes\tdata_attributes\tbrowser_attributes";
let manifest: Promise<string> | undefined;

// Share one on-demand fetch between the genome picker and the graph. A stale
// view may cancel its own BigWig reads without cancelling other consumers.
export function loadHprcManifest() {
  manifest ??= readGenomeText("https://epigenome.humanpangenome.org/data/tracks.tsv", "hprc")
    .then(text => {
      if (text.split(/\r?\n/, 1)[0] !== columns) throw new Error("The HPRC track manifest has an unexpected format.");
      return text;
    })
    .catch(error => { manifest = undefined; throw error; });
  return manifest;
}

// Parse a sample once across both phases, all four signals and later pans.
const parsed = new Map<string, { assay: string; data: Row }[]>();
let source: string | undefined;
function sampleRows(text: string, sample: string) {
  if (source !== text) {
    source = text;
    parsed.clear();
  }
  const cached = parsed.get(sample);
  if (cached) return cached;
  const [header, ...lines] = text.split(/\r?\n/);
  if (header !== columns) throw new Error("The HPRC track manifest has an unexpected format.");
  const rows: { assay: string; data: Row }[] = [];
  for (const line of lines) {
    if (!line.startsWith(sample + "\t")) continue;
    const fields = line.split("\t");
    if (fields.length !== 5) continue;
    try {
      const data = JSON.parse(fields[4]);
      if (data && typeof data === "object") rows.push({ assay: fields[1], data });
    } catch {
      // A broken optional assay should not hide the rest of the sample.
    }
  }
  parsed.set(sample, rows);
  return rows;
}

// The graph already has its own coordinate mapping. Both entry points
// require the same unique assay, phase, metadata and exact public file.
function lookup(text: string, sample: string) {
  const rows = sampleRows(text, sample);
  const bases = ["hprc-epigenome.s3.us-east-2.amazonaws.com", "hprc-epigenome.s3.amazonaws.com"]
    .map(host => `https://${host}/samples/${sample}/`);
  return (layer: keyof typeof kinds, coordinate: string, file: string, querygenome?: string) => {
    const [assay, type] = kinds[layer];
    const reference = coordinate === "hg38" || coordinate === "chm13";
    const matches = rows.filter(({ assay: kind, data }) =>
      kind === assay && data.type === type && data.coordinate === coordinate &&
      data.querygenome === querygenome &&
      (data.metadata?.genome === coordinate || (reference && data.metadata?.genome === undefined)) &&
      bases.some(base => data.url === base + file));
    return matches.length === 1 ? matches[0].data.url : undefined;
  };
}

export type SignalKind = "ont" | "pacbio" | "plus" | "minus";

export function hprcSignalUrl(text: string, label: string, kind: SignalKind) {
  const match = /^((?:HG|NA)(?:\d{3}|\d{5}))#([12])$/.exec(label);
  if (!match) return;
  const [, sample, phase] = match;
  const coordinate = sample + "_" + phase;
  const find = lookup(text, sample);
  if (kind === "plus" || kind === "minus") {
    return find("expression", coordinate, `expression.${kind}.hap${phase}.specific.bw`);
  }
  const platform = kind === "ont" ? "ONT" : "PacBio";
  return find("accessibility", coordinate, `fiberseq.${platform}.all.percent.accessible.bw`);
}

// The portal's Year 2 haplotypes have their own coordinate system. Use its
// query IDs verbatim. A matching UCSC sample name cannot establish haplotype
// numbering, contig names or coordinate equivalence.
export function parseHprcTracks(
  text: string, sample: string, reference: HprcReference, files?: ReadonlySet<string>,
): HprcTrack[] {
  if (!/^(?:HG|NA)(?:\d{3}|\d{5})$/.test(sample) || (reference !== "hg38" && reference !== "t2t-chm13-v2.0")) {
    throw new Error("Invalid HPRC sample or reference.");
  }
  const find = lookup(text, sample);
  const ref = reference === "hg38" ? "hg38" : "chm13";
  const result: HprcTrack[] = [];

  // Match the complete expected URL, type and coordinate tuple. Never forward
  // arbitrary labels, options, metadata, alternate indexes or nested tracks.
  function add(layer: keyof typeof kinds, coordinate: string, file: string, name: string,
    options: ITrackModel["options"] = {}, querygenome?: string) {
    const url = find(layer, coordinate, file, querygenome);
    const genome = coordinate === ref ? reference : coordinate;
    const key = `samples/${sample}/${file}`;
    const missing = files && (!files.has(key) || (file.endsWith(".gz") && !files.has(key + ".tbi")));
    if (!url || missing) {
      if (layer === "alignment") throw new Error(`Could not verify both ${sample} alignments to ${reference}.`);
      return;
    }
    result.push({ layer, track: {
      id: `hprc-${genome}-${file}`, name, type: kinds[layer][1], genome, isSelected: false,
      url, metadata: { genome }, options,
      ...(querygenome && { querygenome }),
    } });
  }

  function expression(coordinate: string, suffix: string, label: string) {
    for (const strand of ["plus", "minus"]) {
      add("expression", coordinate, `expression.${strand}.${suffix}.bw`,
        `${label} Kinnex (${strand})`, { color: "#10b981", color2: "#0d9668" });
    }
  }

  expression(ref, ref, `${sample} ${ref}`);
  add("hic", ref, `${ref}.hic`, `${sample} ${ref} Hi-C`,
    { displayMode: "heatmap", normalization: "SCALE", binSize: "10000" });
  for (const hap of [1, 2]) {
    const query = `${sample}_${hap}`;
    const label = `${sample} hap${hap}`;
    add("alignment", ref, `hap${hap}_vs_${ref}.gz`, `${ref} vs ${label}`, {}, query);
    add("genes", query, `hap${hap}.refbed.gz`, `${label} CAT2 genes`, { maxRows: 4, label: `Hap ${hap} · CAT2 genes` });
    add("methylation-ont", query, `methylation.ONT.hap${hap}.modbed.gz`,
      `${label} ONT methylation`, { color: "#06b6d4", displayMode: "summary", label: `Hap ${hap} · ONT 5mC` });
    add("methylation-pacbio", query, `methylation.PacBio.hap${hap}.methylc.gz`,
      `${label} PacBio methylation`, { isCombineStrands: true, colorsForContext: { CG: { color: "#0891b2", background: "white" } } });
    expression(query, `hap${hap}.specific`, label);
    for (const platform of ["ONT", "PacBio"]) {
      add("accessibility", query, `fiberseq.${platform}.all.percent.accessible.bw`,
        `${label} ${platform} Fiber-seq accessible (%)`, { color: "#f59e0b", yScale: "fixed", yMin: 0, yMax: 100 });
    }
  }
  return result;
}
