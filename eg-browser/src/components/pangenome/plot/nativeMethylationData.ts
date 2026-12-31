import { BigWig, type Feature } from "@gmod/bbi";
import { RemoteFile } from "generic-filehandle2";
import { genArkBase } from "wuepgg3-track/src/genome-hub/genark.mjs";
import { originalBigWigRecords } from "wuepgg3-track/src/getRemoteData/readerRequest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { verifiedNativeAssembly, type NativeCandidate } from "./nativeLocusLink";
import type { SignalInterval } from "./signalProjection";

export function nativeFile(url: string, signal: AbortSignal) {
  // RemoteFile includes its source in retry warnings and wrapped errors.
  // Supply the actual URL only to fetch so signed links stay out of logs.
  return new RemoteFile("native track", {
    async fetch(_input, init) {
      if (!new Headers(init?.headers).has("range")) throw new Error("Expected a native track byte range");
      const response = await fetch(url, {
        ...init, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
      });
      if (response.status !== 206) {
        void response.body?.cancel();
        throw new Error("Expected a native track byte range");
      }
      return response;
    },
  });
}

// HPRC BigWigs use full PanSN names. Require an exact match before querying
// the original records, for both the single-site and full-window readers.
export async function readNativeBigWig(
  candidate: NativeCandidate, url: string, size: number, start: number, end: number, signal: AbortSignal,
) {
  const reader = new BigWig({ filehandle: nativeFile(url, signal) });
  const name = candidate.label + "#" + candidate.contig;
  const header = await reader.getHeader({ signal });
  const id = header.refsByName[name];
  const ref = header.refsByNumber[id];
  if (header.fileType !== "bigwig" || ref?.name !== name || ref.id !== id || ref.length !== size) return;
  return readBigWigWindow(reader, ref, start, end, signal);
}

export async function readBigWigWindow(
  reader: BigWig, ref: { name: string; id: number; length: number }, start: number, end: number, signal: AbortSignal,
) {
  const { name, id, length: size } = ref;
  signal.throwIfAborted();
  const records = await reader.getFeatures(name, start, end, { ...originalBigWigRecords, signal });
  signal.throwIfAborted();
  // GMOD can include the record ending exactly at the left edge.
  return records.filter(record => {
    if (record.chromId !== undefined && record.chromId !== id) return false;
    if (!Number.isSafeInteger(record.start) || !Number.isSafeInteger(record.end) ||
        record.start < 0 || record.start >= record.end || record.end > size) throw new Error("Invalid BigWig interval");
    return record.end > start && record.start < end;
  });
}

// Preserve signed scores and measured zero. BigWig blocks can extend past
// the query. Clip to the donor window without filling gaps or counting twice.
export function signalIntervals(
  features: Feature[], start: number, end: number, percent = false,
): SignalInterval[] {
  if (features.length > end - start) throw new Error("Too many intervals for this window.");

  const records = features.map(feature => {
    const value = feature.score;
    if (feature.summary || value === undefined || !Number.isFinite(value) ||
        (percent && (value < 0 || value > 100))) throw new Error("Expected original, finite BigWig scores.");
    return { start: Math.max(start, feature.start), end: Math.min(end, feature.end), value };
  }).sort((a, b) => a.start - b.start);
  for (let i = 1; i < records.length; i++) {
    if (records[i].start < records[i - 1].end) throw new Error("BigWig intervals overlap.");
  }
  return records;
}

export function nativePercentage(call: Feature) {
  return !call.summary && Number.isSafeInteger(call.start) && call.end === call.start + 1 &&
    call.score !== undefined && call.score >= 0 && call.score <= 100 ? call.score : null;
}

export async function nativeMethylation(
  candidate: NativeCandidate, c: number, catalog: SiteCatalog, signal: AbortSignal,
) {
  const { id, start, end } = candidate;
  if (!Number.isSafeInteger(c) || c < start || c + 1 >= end) return;
  signal.throwIfAborted();
  const assembly = await verifiedNativeAssembly(candidate, catalog);
  const url = genArkBase(id) + "contrib/hprc2annot/methylation.bw";
  if (!assembly?.config.defaultTracks.some(track => track.type === "bigwig" && track.url === url)) return;
  signal.throwIfAborted();
  const calls = await readNativeBigWig(candidate, url, assembly.size, c, c + 1, signal);
  if (!calls) return;
  const value = calls.length === 1 && calls[0].start === c ? nativePercentage(calls[0]) : null;
  return { c, value, url };
}
