import isEqual from "lodash/isEqual";
import type { IGenome, ITrackModel } from "wuepgg3-track";
import { isRefBed } from "wuepgg3-track/src/geneSearch/sources";
import { parsePublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";

export type GenomeAnnotationChange = Partial<Pick<IGenome, "annotationTracks" | "defaultTracks">> & {
  dirty: boolean;
  error?: string;
};

type Track = Partial<ITrackModel>;

export interface GeneRow {
  // Original array offsets keep the matching records stable across edits.
  gene?: number;
  opening?: number;
  label: string;
  url: string;
  indexUrl: string;
  searchIndex: string;
  searchable: boolean;
  open: boolean;
  removed: boolean;
}

export function newGene(): GeneRow {
  return { removed: false, label: "", url: "", indexUrl: "", searchIndex: "", searchable: true, open: true };
}

function publicUrl(raw: string) {
  if (typeof raw !== "string" || !/^https:\/\//i.test(raw)) return;
  try {
    return new URL(parsePublicFasta({ url: raw }).url).href;
  } catch {
    return;
  }
}

function editable(track: Track, genome: IGenome) {
  const assembly = track.metadata?.genome || track.genome;
  return !track.fileObj && !track.isText && !(Array.isArray(track.files) ? track.files.length : track.files) &&
    (!assembly || assembly === genome.id || assembly === genome.name) &&
    (!track.indexUrl || publicUrl(track.indexUrl)) &&
    (!track.options?.searchIndex || publicUrl(track.options.searchIndex));
}

function locations(tracks: Track[]) {
  const byUrl = new Map<string, number[]>();
  tracks.forEach((track, i) => {
    if (!track || !isRefBed(track) || !track.url) return;
    const url = publicUrl(track.url);
    if (url) byUrl.set(url, [...(byUrl.get(url) ?? []), i]);
  });
  return byUrl;
}

export function geneRows(genome: IGenome) {
  const genes: Track[] = genome.annotationTracks?.Genes ?? [];
  const defaults: Track[] = genome.defaultTracks ?? [];
  if (!Array.isArray(genes) || genes.some(Array.isArray)) return;
  const sources = locations(genes);
  const openings = locations(defaults);
  const rows: GeneRow[] = [];
  for (const [url, positions] of sources) {
    const matches = openings.get(url) ?? [];
    // A repeated file could represent several views of the same data. Do not
    // infer which one should be replaced or removed.
    if (positions.length !== 1 || matches.length > 1) continue;
    const gene = positions[0], opening = matches[0];
    const track = genes[gene];
    if (!editable(track, genome) || (opening !== undefined && !editable(defaults[opening], genome))) continue;
    const data = track.url!;
    const names = track.options?.searchIndex;
    rows.push({
      gene, opening, open: opening !== undefined, removed: false,
      label: String(track.options?.label || track.label || track.name || "refBed"),
      url: data,
      indexUrl: track.indexUrl === data + ".tbi" ? "" : track.indexUrl || "",
      searchable: !!names, searchIndex: names === data + ".names.tsv.gz" ? "" : names || "",
    });
  }
  return rows;
}

function updated(track: Track, row: GeneRow) {
  const url = row.url.trim();
  const label = row.label.trim();
  const options = { ...track.options };
  if (options.label !== undefined) options.label = label;
  if (row.searchable) options.searchIndex = row.searchIndex.trim() || url + ".names.tsv.gz";
  else delete options.searchIndex;
  return {
    ...track, type: track.type || "refbed", name: track.name || label,
    label, url, indexUrl: row.indexUrl.trim() || url + ".tbi", options,
  };
}

export function annotationChanges(genome: IGenome, original: GeneRow[], rows: GeneRow[]): GenomeAnnotationChange {
  const genes: Track[] = [...(genome.annotationTracks?.Genes ?? [])];
  const defaults: Track[] = [...(genome.defaultTracks ?? [])];
  let dirty = false;
  const removed = new Set<number>(), closed = new Set<number>();
  const names = new Set([...genes, ...defaults].map(t => t?.name));
  for (const [i, row] of rows.entries()) {
    if (isEqual(row, original[i]) || (row.removed && row.gene === undefined)) continue;
    dirty = true;
    if (row.opening !== undefined && (row.removed || !row.open)) closed.add(row.opening);
    if (row.removed) {
      removed.add(row.gene!);
      continue;
    }
    const gene = updated(row.gene === undefined ? {} : genes[row.gene], row);
    // Annotation Tracks uses name for selection, even when labels repeat.
    if (row.gene === undefined) {
      for (let n = 2; names.has(gene.name); ++n) gene.name = gene.label + " (" + n + ")";
      names.add(gene.name);
    }
    if (!gene.label || gene.label.length > 120 || /\p{Cc}/u.test(gene.label)) {
      return { dirty, error: "Enter a track label of 1–120 characters." };
    }
    const files = [gene.url, gene.indexUrl, ...(row.searchable ? [gene.options.searchIndex] : [])].map(publicUrl);
    if (!files.every(Boolean)) return { dirty, error: "Use public HTTPS file URLs without credentials, spaces, query parameters or fragments." };
    if (/\.(?:tbi|csi|names\.tsv\.gz)$/i.test(gene.url)) {
      return { dirty, error: "Choose the refBed data file for the refBed URL." };
    }
    if (new Set(files).size !== files.length) return { dirty, error: "Use separate URLs for the refBed file and each index." };
    genes[row.gene ?? genes.length] = gene;
    if (row.open) {
      if (row.opening === undefined) defaults.push(gene);
      else defaults[row.opening] = updated(defaults[row.opening], row);
    }
  }
  if (!dirty) return { dirty };
  const Genes = genes.filter((_, i) => !removed.has(i));
  const defaultTracks = defaults.filter((_, i) => !closed.has(i));
  const sourceUrls = locations(Genes), defaultUrls = locations(defaultTracks);
  for (const row of rows) {
    if (row.removed) continue;
    const url = publicUrl(row.url.trim());
    if (url && (sourceUrls.get(url)?.length !== 1 || (defaultUrls.get(url)?.length ?? 0) !== Number(row.open))) {
      return { dirty, error: "This file is already in the genome. Use a different refBed URL." };
    }
  }
  return { dirty, annotationTracks: { ...genome.annotationTracks, Genes }, defaultTracks };
}
