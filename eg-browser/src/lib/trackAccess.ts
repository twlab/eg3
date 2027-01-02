import { savedPublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { NETWORK_ERROR, trackFetchMessage } from "wuepgg3-track/src/getRemoteData/trackFetchError";
import type { TrackFile } from "./shareTrackFiles";

export const batchSize = 50;
const concurrency = 4;
const timeoutMs = 10_000;

type FileRef = { role: TrackFile["role"]; range: boolean; id: number | null };
export type FileResult = "partial" | "whole" | { problem: string };

// Apply the Browser's existing public-file policy before making an anonymous
// request. Never keep skipped addresses in the plan, UI or diagnostic messages.
function publicFile(raw: string): string | undefined {
  if (!savedPublicFasta({ url: raw })) return;
  const url = new URL(raw);
  if (url.protocol === "https:" && !url.port) return url.href;
}

// One request per file even across tracks and file roles. Keep the range
// requirement with the reader, since it can differ for the same source.
export function planAccess(files: TrackFile[][]) {
  const ids = new Map<string, number>();
  const rows = files.map(row => row.map(({ url, role, range }): FileRef => {
    const address = publicFile(url);
    if (!address) return { role, range, id: null };
    if (!ids.has(address)) ids.set(address, ids.size);
    return { role, range, id: ids.get(address)! };
  }));
  return { urls: Array.from(ids.keys()), rows };
}

const roles = { data: "Data", index: "Index", names: "Name index" };

export function rowAccess(row: FileRef[], results: FileResult[]) {
  const problems = new Set<string>();
  let skipped = false;
  let pending = false;
  for (const { id, role, range } of row) {
    if (id === null) {
      skipped = true;
      continue;
    }
    const result = results[id];
    if (!result) pending = true;
    else if (typeof result === "object") problems.add(roles[role] + " · " + result.problem);
    else if (range && result === "whole") problems.add(roles[role] + " · Server ignored the byte range");
  }
  return { problems: [...problems], skipped, pending };
}

async function probe(url: string, signal: AbortSignal): Promise<FileResult> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetch(url, {
      method: "GET", mode: "cors", headers: { Range: "bytes=0-0" },
      signal: controller.signal, redirect: "manual", credentials: "omit",
      referrerPolicy: "no-referrer", cache: "no-store",
    });
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      return { problem: "Redirected. Check the final URL." };
    }
    if (response.status !== 200 && response.status !== 206) {
      return { problem: trackFetchMessage("HTTP " + response.status, "Unexpected response") };
    }
    if (/^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type") ?? "")) {
      return { problem: "Received a web page instead of a file" };
    }
    // Content-Range is often hidden by CORS even when 206 is readable.
    const range = response.headers.get("content-range");
    const length = response.headers.get("content-length");
    if (!response.body || length === "0") return { problem: "Empty file" };
    if (response.status === 206 && (
      (length !== null && length !== "1") ||
      (range !== null && !/^bytes 0-0\/(?:[1-9]\d*|\*)$/i.test(range))
    )) {
      return { problem: "Unexpected byte range" };
    }
    // Never buffer a whole track if the host ignored Range.
    const { value } = await response.body.getReader().read();
    if (!value?.length) return { problem: "Empty file" };
    if (response.status === 200) return "whole";
    return value.length === 1 ? "partial" : { problem: "Unexpected byte range" };
  } catch {
    return { problem: controller.signal.aborted ? "Timed out" : NETWORK_ERROR };
  } finally {
    abort();
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

// Stop the queue as well as active requests on cancellation. Results belong
// only to the mounted preview, never to tracks, session state or shared URLs.
export async function checkFiles(urls: string[], signal: AbortSignal, progress: (done: number) => void) {
  let cursor = 0;
  let done = 0;
  const results: FileResult[] = [];
  async function worker() {
    while (!signal.aborted && cursor < urls.length) {
      const position = cursor++;
      results[position] = await probe(urls[position], signal);
      if (!signal.aborted) progress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return results;
}
