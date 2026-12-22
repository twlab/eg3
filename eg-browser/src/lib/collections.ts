import type { CollectionRow } from "./collectionRows";

export type Project = "ENCODE" | "4DN";

const all = ["chip", "signals", "hic", "other"] as const;
export const categories = {
  chip: "ChIP signals",
  signals: "Other signals",
  hic: "Contact maps",
  other: "Peaks & annotations",
  "4dn": "4DN",
};
export type Category = keyof typeof categories;

const encode = new Map<string, readonly Category[]>([
  ["hg38", all], ["hg19", all], ["mm10", all], ["mm9", ["signals", "hic"]],
  ["dm6", ["chip", "other"]], ["ce11", ["chip", "other"]],
]);
const fourDn = new Map([
  ["hg38", "GRCh38"], ["mm10", "GRCm38"], ["danRer11", "GRCz11"],
  ["dm6", "dm6"], ["galGal5", "galGal5"],
]);

export function projectsFor(session?: { genomeId: string; customGenome?: boolean | null } | null) {
  const projects: Project[] = [];
  if (session && !session.customGenome) {
    if (encode.has(session.genomeId)) projects.push("ENCODE");
    if (fourDn.has(session.genomeId)) projects.push("4DN");
  }
  return projects;
}

export function categoriesFor(project: Project, genome: string): readonly Category[] {
  if (project === "ENCODE") return encode.get(genome) ?? [];
  return fourDn.has(genome) ? ["4dn"] : [];
}

const defaultCatalog = "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json";

export function collectionSource(genome: string, category: Category, catalogUrl: string | null) {
  if (category === "4dn") {
    const assembly = fourDn.get(genome);
    if (!assembly) throw new Error("No 4DN catalog for this assembly.");
    const url = "https://raw.githubusercontent.com/igvteam/igv-data/main/data/4dn/4dn_" + assembly + "_tracks.txt";
    return { url, assembly, category };
  }
  if (!encode.get(genome)?.includes(category)) throw new Error("No matching ENCODE catalog.");
  const url = new URL(genome + "/collections/encode-" + category + ".json", catalogUrl ?? defaultCatalog);
  return { url: url.href, assembly: genome, category };
}

export interface Filters {
  query: string;
  assay: string;
  output: string;
  page: number;
}
export const pageSize = 30;
export type Request = ReturnType<typeof collectionSource> | Filters;
export type Result =
  | { error: string }
  | { assays: string[]; outputs: string[] }
  | { rows: CollectionRow[]; count: number; page: number; query: string };
