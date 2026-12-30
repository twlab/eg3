import { BigWig } from "@gmod/bbi";
import { RemoteFile } from "generic-filehandle2";
import { genArkBase } from "wuepgg3-track/src/genome-hub/genark.mjs";
import { originalBigWigRecords } from "wuepgg3-track/src/getRemoteData/readerRequest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { verifiedNativeAssembly, type NativeCandidate } from "./nativeLocusLink";

export async function nativeMethylation(
  candidate: NativeCandidate, c: number, catalog: SiteCatalog, signal: AbortSignal,
) {
  const { id, label, contig, start, end } = candidate;
  if (!Number.isSafeInteger(c) || c < start || c + 1 >= end) return;
  signal.throwIfAborted();
  const assembly = await verifiedNativeAssembly(candidate, catalog);
  const url = genArkBase(id) + "contrib/hprc2annot/methylation.bw";
  if (!assembly?.config.defaultTracks.some(track => track.type === "bigwig" && track.url === url)) return;
  signal.throwIfAborted();

  const filehandle = new RemoteFile(url, {
    async fetch(input, init) {
      const response = await fetch(input, {
        ...init, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal,
      });
      if (response.status !== 206) {
        void response.body?.cancel();
        throw new Error("Expected a UCSC byte range");
      }
      return response;
    },
  });
  const reader = new BigWig({ filehandle });
  const name = label + "#" + contig;
  const header = await reader.getHeader({ signal });
  const ref = header.refsByNumber[header.refsByName[name]];
  if (header.fileType !== "bigwig" || ref?.name !== name || ref.length !== assembly.size) return;

  // Only accept a single original percentage at the native forward-strand
  // cytosine. Neither a zoom summary nor a nearby call measures this CpG.
  const calls = await reader.getFeatures(name, c, c + 1, { ...originalBigWigRecords, signal });
  const call = calls[0];
  const value = calls.length === 1 && !call.summary && call.start === c && call.end === c + 1 &&
    call.score !== undefined && call.score >= 0 && call.score <= 100 ? call.score : null;
  return { c, value, url };
}
