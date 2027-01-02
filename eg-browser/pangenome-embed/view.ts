import { displayRegion, examplesFor, pathKey, type Locus } from "@/components/pangenome/comparison";
import type { OpenGraph } from "@/components/pangenome/GraphComparison";
import type { ComparisonView } from "@/components/pangenome/sharedView";
import { sessionComparison } from "@/lib/pangenomeSession";

declare const __PG_REFERENCE_LENGTHS__: Record<string, Record<string, number>>;

export function referenceLengths(assembly: string) {
  return new Map(Object.entries(__PG_REFERENCE_LENGTHS__[assembly]));
}

export function parsePosition(position: string, lengths: Map<string, number>): Locus {
  const match = typeof position === "string" && /^([\w.-]+):([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(position);
  if (match) {
    const [, contig, first, last] = match;
    const start = Number(first) - 1, end = Number(last);
    if (start < end && end <= (lengths.get(contig) ?? 0)) return { contig, start, end };
  }
  throw new Error("Choose a position within the assembly, such as chr6:31502001-31505200.");
}

export function initialView(input: Partial<ComparisonView>): ComparisonView {
  const assembly = input.assembly ?? "hg38";
  const examples = examplesFor(assembly, false);
  if (!examples) throw new Error("Choose hg38 or t2t-chm13-v2.0.");
  const view = {
    graph: "example-1", assembly, position: displayRegion(examples.MICB),
    mode: "linear", lanes: ["HG00438#1", "HG00438#2"], layers: [],
    ...input,
  };
  const valid = sessionComparison({ genomeId: assembly, pangenome: view });
  if (!valid) throw new Error("Invalid pangenome comparison. Check the graph, assembly, haplotypes, mode and selections.");
  parsePosition(valid.position, referenceLengths(assembly));
  return structuredClone(valid);
}

export function checkPaths(view: ComparisonView, graph: OpenGraph) {
  const { haplotypes } = graph.summary;
  if (!view.lanes.every(key => key !== graph.preset?.reference && haplotypes.some(h => pathKey(h) === key))) {
    throw new Error("A selected haplotype is absent from this graph or is already the reference.");
  }
}
