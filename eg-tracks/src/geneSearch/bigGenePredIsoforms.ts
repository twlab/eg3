import { openBigGenePred } from "../getRemoteData/BigGenePredSource";
import type Gene from "../models/Gene";
import { bigGenePredGene } from "./bigGenePred";
import { displayChrom, type TrixMatch } from "./sources";

const readers = new Map<string, ReturnType<typeof openBigGenePred>>();

export function geneReader(url: string, reload = false) {
  const reader = (!reload && readers.get(url)) || openBigGenePred(url, reload ? "reload" : "default");
  readers.delete(url);
  readers.set(url, reader);
  if (readers.size > 3) readers.delete(readers.keys().next().value!);
  return reader;
}

// Resolve one transcript per locus by name. Its overlapping transcripts can
// then be retrieved together instead of doing a B+ tree lookup per isoform.
export async function bigGenePredIsoforms(match: TrixMatch, chromosomes: object, signal: AbortSignal) {
  const { source, ids } = match;
  const bb = geneReader(source.url);
  const header = await bb.getHeader({ signal });
  if (header.fileType !== "bigbed" || header.fieldCount < 20 ||
      !(await bb.readIndices({ signal })).some(index => index.field === 3)) {
    throw new Error("Expected a bigGenePred file indexed by name");
  }
  const requested = new Set(ids);
  const pending = new Set(requested);
  const genes = new Map<string, Gene>();
  const opts = { signal };
  let lookups = 0;
  while (pending.size) {
    signal.throwIfAborted();
    if (++lookups > 16) throw new Error("Too many distinct Trix loci");
    const id = pending.values().next().value!;
    pending.delete(id);
    const seeds = await bb.searchExtraIndex(id, opts);
    if (!seeds.length) throw new Error("Trix entry missing from the BigBed name index");
    for (const seed of seeds) {
      const native = header.refsByNumber[seed.chromId]?.name;
      const chr = native && displayChrom(native, chromosomes);
      if (!chr) continue;
      const add = (item: typeof seed) => {
        if (item.chromId !== seed.chromId) return;
        const gene = bigGenePredGene(item, chr, source.label);
        if (!gene || !requested.has(gene.id)) return;
        pending.delete(gene.id);
        genes.set(JSON.stringify([gene.id, chr, item.start, item.end, gene.strand]), gene);
      };
      add(seed);
      if (pending.size) {
        for (const item of await bb.getFeatures(native, seed.start, seed.end, opts)) add(item);
      }
    }
  }
  return [...genes.values()].sort((a, b) => a.locus.chr.localeCompare(b.locus.chr) ||
    a.locus.start - b.locus.start || b.locus.end - a.locus.end || a.id.localeCompare(b.id));
}
