import { BigWig } from "@gmod/bbi";
import { BlobFile } from "generic-filehandle2";
import { isBigWigUrl } from "./customSignal";
import type { NativeCandidate } from "./nativeLocusLink";
import { nativeFile, readBigWigWindow, signalIntervals } from "./nativeMethylationData";
import type { SignalInterval } from "./signalProjection";

// The caller verifies the assembly and binds a file to a particular path.
// Only an explicit binding permits a bare, versioned donor contig.
export async function readCustomBigWig(
  input: File | string, donor: NativeCandidate, size: number, signal: AbortSignal,
): Promise<SignalInterval[]> {
  signal.throwIfAborted();
  const { label, contig, start, end } = donor;
  if (!/^[A-Z]{1,6}\d+\.[1-9]\d*$/.test(contig) || !Number.isSafeInteger(size) ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > size) {
    throw new Error("Choose a verified donor contig and interval.");
  }
  if (end - start > 150000) throw new Error("Zoom in to 150 kb or less on the donor path.");
  if (typeof input === "string" && !isBigWigUrl(input)) throw new Error("Use a direct HTTPS BigWig URL.");

  const filehandle = typeof input === "string" ? nativeFile(input, signal) : new BlobFile(input);
  const reader = new BigWig({ filehandle });
  // Never display parser or fetch exceptions, which can include private paths.
  function unreadable(): never {
    signal.throwIfAborted();
    throw new Error(typeof input === "string"
      ? "Cannot read BigWig. Check the URL, CORS and byte-range support."
      : "Cannot read file. Choose a valid BigWig (.bw or .bigWig).");
  }
  const header = await reader.getHeader({ signal }).catch(unreadable);
  signal.throwIfAborted();
  if (header.fileType !== "bigwig") throw new Error("Choose a BigWig (.bw or .bigWig).");
  const full = label + "#" + contig;
  const matches = Object.values(header.refsByNumber).filter(ref => ref.name === full || ref.name === contig);
  if (!matches.length) throw new Error("Expected " + full + " or " + contig + " in the BigWig.");
  const [ref] = matches;
  if (matches.length !== 1 || header.refsByName[ref.name] !== ref.id) {
    throw new Error("Ambiguous BigWig. Use only one entry for " + contig + ".");
  }
  if (ref.length !== size) throw new Error("Expected " + contig + " to be " + size + " bp long.");
  const features = await readBigWigWindow(reader, ref, start, end, signal).catch(unreadable);
  return signalIntervals(features, start, end);
}
