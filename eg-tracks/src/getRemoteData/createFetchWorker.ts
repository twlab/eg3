import { workerLocalFetchTypeMap } from "../getLocalData/localFetchTypeMap";
import { workerFetchTypeMap } from "./fetchTypeMap";
import { fetchGenomeAlignData, fetchTrackBatch } from "./fetchFunctions";

export type FetchWorkerRequest =
  | { kind: "tracks"; payload: Record<string, unknown>[] }
  | { kind: "alignment"; payload: Record<string, unknown> };

if (
  typeof self !== "undefined" &&
  "postMessage" in self &&
  "onmessage" in self &&
  typeof (self as any).importScripts !== "undefined"
) {
  self.onmessage = async ({ data }: MessageEvent<FetchWorkerRequest>) => {
    try {
      const result = data.kind === "alignment"
        ? await fetchGenomeAlignData(data.payload)
        : await fetchTrackBatch(data.payload, workerFetchTypeMap, workerLocalFetchTypeMap);
      postMessage(result);
    } catch (error) {
      postMessage({
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  };
}
