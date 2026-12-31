import { BigBed } from "@gmod/bbi";
import { bigGenePredGene } from "wuepgg3-track/src/geneSearch/bigGenePred";
import { genArkBase } from "wuepgg3-track/src/genome-hub/genark.mjs";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { verifiedNativeAssembly, walkCandidate, type NativeCandidate } from "./nativeLocusLink";
import { nativeFile, nativePercentage, readNativeBigWig } from "./nativeMethylationData";
import type { Span } from "./projection";

// Coordinates are always native, zero-based and half-open. Keep the full
// transcript (including off-screen exons) even for an intronic query.
export interface NativeGene extends Span {
  name: string;
  id: string;
  strand: "+" | "-";
  exons: Span[];
}
export interface NativeCall { c: number; value: number }
export interface ProfileTrack<T> {
  status: "ok" | "unavailable" | "error";
  records: T[];
  url: string;
}
export interface NativeProfile {
  ont: ProfileTrack<NativeCall>;
  genes: ProfileTrack<NativeGene>;
}

async function loadCalls(
  candidate: NativeCandidate, url: string, size: number, signal: AbortSignal,
): Promise<NativeCall[] | undefined> {
  const { start, end } = candidate;
  const calls = await readNativeBigWig(candidate, url, size, start, end, signal);
  if (!calls) return;
  // Do not choose between repeated calls or return an unlabeled partial profile.
  if (calls.length > end - start) throw new Error("Too many ONT records");
  const seen = new Set<number>();
  const records = calls.map(call => {
    const value = nativePercentage(call);
    if (value === null || seen.has(call.start)) throw new Error("Invalid or duplicate ONT record");
    seen.add(call.start);
    return { c: call.start, value };
  });
  return records.sort((a, b) => a.c - b.c);
}

async function loadGenes(
  candidate: NativeCandidate, url: string, size: number, signal: AbortSignal,
): Promise<NativeGene[] | undefined> {
  const reader = new BigBed({ filehandle: nativeFile(url, signal) });
  const header = await reader.getHeader({ signal });
  // CAT uses the versioned GenBank contig in the phase-specific assembly.
  const { contig, start, end } = candidate;
  const id = header.refsByName[contig];
  const ref = header.refsByNumber[id];
  if (header.fileType !== "bigbed" || header.fieldCount < 20 || header.definedFieldCount !== 12 ||
      ref?.name !== contig || ref.id !== id || ref.length !== size) return;
  signal.throwIfAborted();
  const items = await reader.getFeatures(contig, start, end, { signal });
  signal.throwIfAborted();
  // A compressed block can include neighboring contigs. Check chromId
  // explicitly, as in EG3's standalone bigGenePred reader.
  const records: NativeGene[] = [];
  let exonCount = 0;
  for (const item of items) {
    if (item.chromId !== id || item.end <= start || item.start >= end) continue;
    const gene = bigGenePredGene(item, contig);
    if (!gene || item.summary || item.end > size || (gene.strand !== "+" && gene.strand !== "-")) {
      throw new Error("Invalid CAT transcript");
    }
    const starts = String(gene.dbRecord.exonStarts).split(",");
    const ends = String(gene.dbRecord.exonEnds).split(",");
    exonCount += starts.length;
    if (records.length >= 4096 || exonCount > 65536) throw new Error("Too many CAT annotations");
    records.push({ name: gene.name, id: gene.id, start: item.start, end: item.end, strand: gene.strand,
      exons: starts.map((left, i) => ({ start: Number(left), end: Number(ends[i]) })) });
  }
  return records.sort((a, b) => a.start - b.start || a.end - b.end);
}

// The two files can fail independently. Distinguish empty, unavailable or
// mismatched tracks from failed reads. Propagate cancellation to the caller.
async function track<T>(url: string, signal: AbortSignal, read: () => Promise<T[] | undefined>): Promise<ProfileTrack<T>> {
  try {
    const records = await read();
    signal.throwIfAborted();
    return { url, status: records ? "ok" : "unavailable", records: records ?? [] };
  } catch {
    signal.throwIfAborted();
    return { url, status: "error", records: [] };
  }
}

function emptyTrack<T>(status: "unavailable" | "error"): ProfileTrack<T> {
  return { status, url: "", records: [] };
}

async function readProfile(
  candidate: NativeCandidate, catalog: SiteCatalog, signal: AbortSignal, includeGenes: boolean,
): Promise<NativeProfile> {
  signal.throwIfAborted();
  const { start, end, id } = candidate;
  const emptyProfile = (status: "unavailable" | "error"): NativeProfile => ({
    ont: emptyTrack(status), genes: emptyTrack(status),
  });
  // Apply the limit in donor coordinates too. A large insertion can make a
  // small reference window very large on the selected path.
  if (!id || end - start > 150000 || walkCandidate(candidate, catalog)?.id !== id) {
    return emptyProfile("unavailable");
  }
  let assembly;
  try {
    assembly = await verifiedNativeAssembly(candidate, catalog);
  } catch {
    signal.throwIfAborted();
    return emptyProfile("error");
  }
  signal.throwIfAborted();
  if (!assembly) return emptyProfile("unavailable");
  const { size, config } = assembly;
  const base = genArkBase(id) + "contrib/hprc2annot/";
  const ontUrl = base + "methylation.bw";
  const genesUrl = base + "catGenes.bb";
  const [ont, genes] = await Promise.all([
    track(ontUrl, signal, async () => {
      if (config.defaultTracks.some(t => t.type === "bigwig" && t.url === ontUrl)) {
        return loadCalls(candidate, ontUrl, size, signal);
      }
    }),
    includeGenes ? track(genesUrl, signal, async () => {
      if (config.defaultTracks.some(t => t.type === "biggenepred" && t.url === genesUrl)) {
        return loadGenes(candidate, genesUrl, size, signal);
      }
    }) : emptyTrack<NativeGene>("unavailable"),
  ]);
  return { ont, genes };
}

export function loadNativeProfile(
  candidate: NativeCandidate, catalog: SiteCatalog, signal: AbortSignal,
): Promise<NativeProfile> {
  return readProfile(candidate, catalog, signal, true);
}

// Population heatmaps only need ONT. Avoid a CAT header and feature query per haplotype.
export async function loadNativeOnt(
  candidate: NativeCandidate, catalog: SiteCatalog, signal: AbortSignal,
): Promise<ProfileTrack<NativeCall>> {
  return (await readProfile(candidate, catalog, signal, false)).ont;
}
