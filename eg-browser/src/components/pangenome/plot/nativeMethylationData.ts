import { BigWig, type Feature } from "@gmod/bbi";
import { RemoteFile } from "generic-filehandle2";
import { genArkBase } from "wuepgg3-track/src/genome-hub/genark.mjs";
import { originalBigWigRecords } from "wuepgg3-track/src/getRemoteData/readerRequest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { verifiedNativeAssembly, type NativeCandidate } from "./nativeLocusLink";

export function nativeFile(url: string, signal: AbortSignal) {
  return new RemoteFile(url, {
    async fetch(input, init) {
      const response = await fetch(input, {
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
