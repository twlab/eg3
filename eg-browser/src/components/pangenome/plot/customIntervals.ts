import { BigBed } from "@gmod/bbi";
import { checkCustomWindow, openCustomBbi } from "./customBbi";
import type { DonorInterval } from "./intervalProjection";
import type { NativeCandidate } from "./nativeLocusLink";

const maxTextBytes = 5 * 1024 * 1024;
const tooLarge = "BED exceeds 5 MiB. Convert it to BigBed for range reads.";
const localText = new WeakMap<File, string>();

async function bedText(input: File | string, signal: AbortSignal) {
  const local = typeof input !== "string";
  if (local) {
    const cached = localText.get(input);
    if (cached !== undefined) return cached;
    if (input.size > maxTextBytes) throw new Error(tooLarge);
  }
  function unreadable(): never {
    signal.throwIfAborted();
    throw new Error(local ? "Choose a plain UTF-8 BED file." : "Cannot read BED. Check the HTTPS URL, CORS and UTF-8 format.");
  }
  const response = local ? new Response(input) : await fetch(input, {
    signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
  }).catch(unreadable);
  if (response.status !== 200 || !response.body) {
    void response.body?.cancel().catch(() => {});
    return unreadable();
  }

  // Count decoded response bytes as they arrive, even without Content-Length.
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  try {
    if (Number(response.headers.get("content-length")) > maxTextBytes) throw new Error(tooLarge);
    while (true) {
      const { value, done } = await reader.read().catch(unreadable);
      signal.throwIfAborted();
      bytes += value?.length ?? 0;
      if (bytes > maxTextBytes) throw new Error(tooLarge);
      try {
        text += decoder.decode(value, { stream: !done });
      } catch {
        return unreadable();
      }
      if (done) break;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (text.includes("\0")) return unreadable();
  // Do not retain remote links or responses beyond normal HTTP caching.
  if (local) localText.set(input, text);
  return text;
}

export async function readCustomIntervals(
  format: "bed" | "bigbed", input: File | string, donor: NativeCandidate, size: number, signal: AbortSignal,
): Promise<DonorInterval[]> {
  const records: DonorInterval[] = [];
  // Preserve overlaps, duplicates and original outer coordinates. Clipping
  // belongs to projection, not to the data returned for export and hover.
  function add(start: number, end: number, [name = "", score, strand]: string[]) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > size) {
      throw new Error("Expected a nonempty interval within " + donor.contig + ".");
    }
    if (end <= donor.start || start >= donor.end) return;
    if (records.length >= 10000) throw new Error("Over 10,000 intervals in this window. Zoom in to see them.");
    const record: DonorInterval = { start, end, name: name === "." ? "" : name };
    if (score && score !== ".") {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(score) || !Number.isFinite(Number(score))) {
        throw new Error("Expected a numeric score in BED column 5.");
      }
      record.score = Number(score);
    }
    if (strand && strand !== ".") {
      if (strand !== "+" && strand !== "-") throw new Error("Expected +, - or . in BED column 6.");
      record.strand = strand;
    }
    records.push(record);
  }

  if (format === "bed") {
    checkCustomWindow("BED", input, donor, size, signal);
    const text = await bedText(input, signal);
    signal.throwIfAborted();
    const full = donor.label + "#" + donor.contig;
    let match: string | undefined;
    for (const [line] of text.matchAll(/[^\r\n]+/g)) {
      if (/^\s*(?:$|#|(?:track|browser)\s)/.test(line)) continue;
      const [chrom, start, end, ...fields] = line.trimStart().split("\t", 6);
      if (!chrom || !/^\d+$/.test(start) || !/^\d+$/.test(end)) {
        throw new Error("Expected tab-separated BED columns for contig, start and end.");
      }
      if (chrom !== full && chrom !== donor.contig) continue;
      if (match && match !== chrom) throw new Error("Ambiguous BED. Use one name for " + donor.contig + ".");
      match = chrom;
      add(Number(start), Number(end), fields);
    }
    if (!match) throw new Error("Expected " + full + " or " + donor.contig + " in the BED.");
  } else {
    const { reader, header, ref, unreadable } = await openCustomBbi(BigBed, "BigBed", input, donor, size, signal);
    // BED3+ files may use arbitrary custom columns. Interpret only the
    // standard fields declared in the BigBed header, up to BED6.
    const fields = header.definedFieldCount;
    if (fields < 3 || fields > header.fieldCount) throw new Error("Expected at least three standard BigBed fields.");
    const features = await reader.getFeatures(ref.name, donor.start, donor.end, { signal }).catch(unreadable);
    signal.throwIfAborted();
    for (const item of features) {
      if (item.chromId !== ref.id) continue;
      if (item.summary) throw new Error("Expected original BigBed intervals.");
      add(item.start, item.end, (item.rest ?? "").split("\t", Math.min(fields, 6) - 3));
    }
  }
  return records.sort((a, b) => a.start - b.start || a.end - b.end);
}
