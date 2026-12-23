import type { Genome } from "wuepgg3-track";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";
import { reserved, validBandRange, validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import type { PlotAnalysis } from "./plotAnalysis";
import { isPair } from "./plotData";

// Scatter gestures index the visible pairs. Missing rows still have an
// interval in the analysis, and several points may have the same name.
export function selectedRegionIndices(analysis: PlotAnalysis, selected: ReadonlySet<number>): number[] {
  const indices: number[] = [];
  if (analysis.kind !== "scatter") return indices;
  let point = 0;
  analysis.means.forEach((mean, i) => {
    if (!isPair(mean)) return;
    if (selected.has(point)) indices.push(i);
    point++;
  });
  return indices;
}

// Plots allow repeated labels. Navigation needs unique names, and uses a
// colon to separate each feature name from its coordinates.
function navigationNames(regions: PlotAnalysis["regions"]) {
  const labels = regions.map(({ name, chr, start, end }) => {
    const label = name.replace(/[:\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim();
    return label && !reserved(label) ? label : chr + " " + (start + 1) + " " + end;
  });
  const taken = new Set(labels);
  const next = new Map<string, number>();
  return labels.map(label => {
    let suffix = next.get(label);
    if (suffix === undefined) {
      next.set(label, 2);
      return label;
    }
    let unique: string;
    do {
      unique = label + " (" + suffix++ + ")";
    } while (taken.has(unique));
    next.set(label, suffix);
    taken.add(unique);
    return unique;
  });
}

export function createPlotSet(
  analysis: PlotAnalysis, indices: number[], name: string, genome: Genome, custom: boolean, genomeId = genome.getName(),
): IRegionSet {
  if (!name.trim() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) throw new Error("Enter a set name on one line.");
  if (analysis.genome !== genomeId) throw new Error("Open the assembly used for this plot.");
  if (!indices.length) throw new Error("Select at least one region.");
  if (new Set(indices).size !== indices.length) throw new Error("Select each region only once.");
  const regions = indices.map(i => {
    const region = analysis.regions[i];
    if (!Number.isSafeInteger(i) || !region) throw new Error("Select a region in this plot.");
    const { chr, start, end, chromosomeLength, strand } = region;
    if (!validChromosomeName(chr) || genome.getChromosome(chr)?.getLength() !== chromosomeLength ||
        !validBandRange(start, end, chromosomeLength) || !["+", "-", ".", ""].includes(strand)) {
      throw new Error("A plotted region does not match the current assembly.");
    }
    return region;
  });
  const labels = navigationNames(regions);
  return {
    name: name.trim(),
    genomeName: genome.getName(),
    ...(custom && { customChromosomes: genome._chromosomes.map(c => ({ name: c.getName(), length: c.getLength() })) }),
    // The analyzed intervals already include clipped flanks. Reapplying the
    // source strategy here would move the new set away from the plotted data.
    flankingStrategy: { type: 0, upstream: 0, downstream: 0 },
    features: regions.map(({ chr, start, end, strand }, i) => ({
      name: labels[i], locus: { chr, start, end }, strand,
    })),
  };
}
