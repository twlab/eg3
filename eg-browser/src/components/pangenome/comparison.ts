import type { HaplotypeSummary, PathBounds, PathFragment } from "./gbz/bounds";

export const modes = ["linear", "tube", "variants", "sequence"] as const;
export type Mode = typeof modes[number] | "epigenome" | "walks";

export type Locus = PathFragment & { contig: string };
export type Example = "MICB" | "KIR3DL1";
export const exampleRegions = {
  hg38: {
    sample: "GRCh38",
    MICB: { contig: "chr6", start: 31502000, end: 31505200 },
    KIR3DL1: { contig: "chr19", start: 54821000, end: 54824200 },
  },
  "t2t-chm13-v2.0": {
    sample: "CHM13",
    MICB: { contig: "chr6", start: 31355500, end: 31358700 },
    KIR3DL1: { contig: "chr19", start: 18932000, end: 18935200 },
  },
};

export function examplesFor(id: string, custom: boolean) {
  if (!custom && (id === "hg38" || id === "t2t-chm13-v2.0")) return exampleRegions[id];
}

export function displayRegion({ contig, start, end }: Locus) {
  return contig + ":" + (start + 1) + "-" + end;
}

// The entire failed interval has already passed checkCoverage. Stay inside
// that same fragment even on a second attempt in a very repetitive region.
export function narrowerWindow(locus: Locus): Locus | undefined {
  const span = locus.end - locus.start;
  const width = Math.min(10000, Math.floor(span / 2));
  if (width < 1) return;
  const start = locus.start + Math.floor((span - width) / 2);
  return { contig: locus.contig, start, end: start + width };
}

export const pathKey = (p: HaplotypeSummary) => p.sample + "#" + p.haplotype;

export function graphChoices(paths: HaplotypeSummary[], lengths: Map<string, number>) {
  const refs = new Map<string, Map<string, HaplotypeSummary>>();
  const all = new Set<string>();
  for (const p of paths) {
    const name = pathKey(p);
    all.add(name);
    if (!p.isReference || !lengths.has(p.contig)) continue;
    if (!refs.has(name)) refs.set(name, new Map());
    refs.get(name)!.set(p.contig, p);
  }
  return { refs, all: Array.from(all).sort() };
}

// Prefer two haplotypes from the same individual. Never infer which
// alternate contig corresponds to the reference from its name.
export function initialLanes(options: string[]) {
  const first = options[0];
  if (!first) return [];
  const sample = first.slice(0, first.lastIndexOf("#") + 1);
  const second = options.find(h => h !== first && h.startsWith(sample));
  return second ? [first, second] : [first];
}

export function checkCoverage(locus: Locus, bounds: PathBounds, length: number) {
  if (bounds.start < 0 || bounds.end > length) return "The graph path exceeds this chromosome. Check the assembly and reference.";
  if (bounds.contig !== locus.contig) return "This reference has no graph path on " + locus.contig + ".";
  if (locus.end - locus.start > 150_000) return "Zoom in to 150 kb or less to draw the graph.";
  // Never let a query starting in one fragment silently cross a gap.
  if (!bounds.fragments.some(f => f.start <= locus.start && locus.end <= f.end)) {
    return bounds.fragments.some(f => f.start < locus.end && locus.start < f.end)
      ? "The view crosses a graph boundary. Choose a region inside a single fragment."
      : "This region is outside the graph’s coverage.";
  }
}

export function coveredWindow(bounds: PathBounds, position: Locus): Locus {
  const { contig, fragments } = bounds;
  const center = position.contig === contig ? (position.start + position.end) / 2 : 0;
  const distance = (p: PathFragment) => Math.max(0, p.start - center, center - p.end);
  const closest = fragments.reduce((a, b) => distance(a) <= distance(b) ? a : b);
  const width = Math.min(3200, closest.end - closest.start);
  const mid = distance(closest) ? (closest.start + closest.end) / 2 : center;
  const start = Math.max(closest.start, Math.min(closest.end - width, Math.floor(mid - width / 2)));
  return { contig, start, end: start + width };
}
