import type { SiteCatalog } from "@/lib/genomeCatalog";
import { isHprcTrack } from "wuepgg3-track/src/getRemoteData/hprcContig";
import type { Lane } from "./projection";

export interface NativeCandidate {
  id: string;
  label: string;
  contig: string;
  start: number;
  end: number;
  position: string;
}

// The ordered Release 2 pair only nominates an assembly to check. A phase
// number alone does not map a graph path into assembly coordinates.
export function nativeCandidate(lane: Lane, catalog?: SiteCatalog): NativeCandidate | undefined {
  const { label, range, contig } = lane;
  if (!lane.color || lane.partial || lane.blocks.length !== 1 || !contig || !range) return;
  return walkCandidate({ label, contig, ...range }, catalog);
}

export function walkCandidate(
  { label, contig, start, end }: Pick<NativeCandidate, "label" | "contig" | "start" | "end">, catalog?: SiteCatalog,
): NativeCandidate | undefined {
  const sample = /^((?:HG|NA)(?:\d{3}|\d{5}))#([12])$/.exec(label);
  if (!catalog?.hprc || !sample || !/^[A-Z]{1,6}\d+\.[1-9]\d*$/.test(contig) ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end) return;
  const pair = catalog.hprc.find(entry => entry.name === sample[1]);
  const id = pair?.assemblies[Number(sample[2]) - 1];
  if (!id || !catalog.isDirectoryId(id)) return;
  return { id, label, contig, start, end, position: contig + ":" + (start + 1) + "-" + end };
}

// GenArk validates the versioned hub, its sequence file and chromosome sizes.
// Fetching this metadata does not request any annotation or signal data.
export async function verifiedNativeAssembly(candidate: NativeCandidate, catalog: SiteCatalog) {
  const { id, contig, end } = candidate;
  // A candidate from an earlier catalog must still belong to this sample and phase.
  if (!id || walkCandidate(candidate, catalog)?.id !== id) return;
  const config = await catalog.load(id);
  if (!config) throw new Error("Could not load HPRC assembly metadata");
  if (config.genome.getName() !== id) return;
  const matches = config.genome._chromosomes.filter(chrom => chrom.getName() === contig);
  if (matches.length !== 1) return;
  const size = Number(matches[0].getLength());
  if (!Number.isSafeInteger(size) || end > size) return;
  return { config, size };
}

export async function nativeTrackLink(
  candidate: NativeCandidate,
  catalog: SiteCatalog,
  currentUrl: string,
): Promise<string | undefined> {
  try {
    const { id, position } = candidate;
    const assembly = await verifiedNativeAssembly(candidate, catalog);
    if (!assembly?.config.defaultTracks.some(({ type, url }) =>
      (type === "bigwig" || type === "biggenepred") && url.includes("/" + id + "/") && isHprcTrack(url, type)
    )) return;
    const link = new URL(currentUrl);
    if (link.protocol !== "https:" && link.protocol !== "http:") return;
    link.username = link.password = link.search = link.hash = "";
    link.searchParams.set("genome", id);
    link.searchParams.set("position", position);
    return link.href;
  } catch {
    return;
  }
}
