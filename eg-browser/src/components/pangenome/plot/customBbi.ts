import type { BigBed, BigWig } from "@gmod/bbi";
import { BlobFile, type GenericFilehandle } from "generic-filehandle2";
import { isCustomTrackUrl } from "./customSignal";
import type { NativeCandidate } from "./nativeLocusLink";
import { nativeFile } from "./nativeMethylationData";

export function checkCustomWindow(
  format: "BigWig" | "BigBed" | "BED", input: File | string, donor: NativeCandidate, size: number, signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { contig, start, end } = donor;
  if (!/^[A-Z]{1,6}\d+\.[1-9]\d*$/.test(contig) || !Number.isSafeInteger(size) ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > size) {
    throw new Error("Choose a verified donor contig and interval.");
  }
  if (end - start > 150000) throw new Error("Zoom in to 150 kb or less on the donor path.");
  if (typeof input === "string" && !isCustomTrackUrl(input)) throw new Error("Use a direct HTTPS " + format + " URL.");
}

// The caller binds each custom file to one verified path. Only that explicit
// binding permits a bare, versioned accession instead of the full PanSN name.
export async function openCustomBbi<T extends BigWig | BigBed>(
  Reader: new (options: { filehandle: GenericFilehandle }) => T,
  format: "BigWig" | "BigBed", input: File | string, donor: NativeCandidate, size: number, signal: AbortSignal,
) {
  checkCustomWindow(format, input, donor, size, signal);
  const { label, contig } = donor;
  const filehandle = typeof input === "string" ? nativeFile(input, signal) : new BlobFile(input);
  const reader = new Reader({ filehandle });
  const extensions = format === "BigWig" ? ".bw or .bigWig" : ".bb or .bigBed";
  // Never display parser or fetch exceptions, which can include private paths.
  function unreadable(): never {
    signal.throwIfAborted();
    throw new Error(typeof input === "string"
      ? "Cannot read " + format + ". Check the URL, CORS and byte-range support."
      : "Cannot read file. Choose a valid " + format + " (" + extensions + ").");
  }
  const header = await reader.getHeader({ signal }).catch(unreadable);
  signal.throwIfAborted();
  if (header.fileType !== format.toLowerCase()) throw new Error("Choose a " + format + " (" + extensions + ").");
  const full = label + "#" + contig;
  const matches = Object.values(header.refsByNumber).filter(ref => ref.name === full || ref.name === contig);
  if (!matches.length) throw new Error("Expected " + full + " or " + contig + " in the " + format + ".");
  const [ref] = matches;
  if (matches.length !== 1 || header.refsByName[ref.name] !== ref.id) {
    throw new Error("Ambiguous " + format + ". Use only one entry for " + contig + ".");
  }
  if (ref.length !== size) throw new Error("Expected " + contig + " to be " + size + " bp long.");
  return { reader, header, ref, unreadable };
}
