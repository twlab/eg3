import type { ITrackModel } from "wuepgg3-track";
import { localPairs } from "../localPairs";

const sidecar = /\.(tbi|bai|csi|fai|gzi|ixx?|names\.tsv\.gz)$/i;
const compressed = /\.(gz|bgz|bgzf)$/i;
const bigWig = /\.(bw|bigwig)$/i;
const bigBed = /\.(bb|bigbed|biggenepred|biginteract)$/i;

function layout(track: ITrackModel) {
  const type = (track.type || track.filetype || "").toLowerCase();
  // Reload preserves the file count, even when a hub supplied a display
  // name instead of the filename or the user renamed the whole set.
  const count = (Array.isArray(track.files) && track.files.length) || 1;
  if (count > 1) {
    if (type === "bam") return {
      count, type, extension: /\.bam$/i, hint: "Choose the .bam file and its .bam.bai index together.",
    };
    const searchable = type === "refbed" && count === 3;
    return {
      count, type, extension: compressed, searchable,
      hint: searchable
        ? "Choose the original GTF or GFF3, or the .gz, .gz.tbi and .gz.names.tsv.gz files together."
        : "Choose the .gz file and its .gz.tbi index together.",
    };
  }

  if (track.isText) return { count, type, hint: "Choose the original text file." };
  switch (type) {
    case "bigwig":
    case "dynseq":
      return { count, type, extension: bigWig, hint: "Choose the .bw or .bigWig file." };
    case "bigbed":
    case "biggenepred":
    case "biginteract":
    case "rgbpeak":
      return { count, type, extension: bigBed, hint: "Choose the .bb or .bigBed file." };
    case "hic":
      return { count, type, extension: /\.hic$/i, hint: "Choose the .hic file." };
    case "g3d":
      return { count, type, extension: /\.g3d$/i, hint: "Choose the .g3d file." };
    default:
      return { count, type, hint: "Choose the original track file." };
  }
}

export function expectedTrackFiles(track: ITrackModel): string {
  return layout(track).hint;
}

// Rebuilding a searchable annotation creates exactly three files. Other
// layouts must retain their original file count and sidecar checks.
export function isAnnotationSelection(track: ITrackModel, files: File[]): boolean {
  return !!layout(track).searchable && files.length === 1 && /\.(gtf|gff3?)(\.gz)?$/i.test(files[0].name);
}

export function reselectTrackFiles(track: ITrackModel, files: File[]): File[] {
  const { count, type, extension, hint } = layout(track);
  if (files.length !== count || files.some(file => !(file instanceof File))) {
    throw new Error(hint);
  }
  const ordered = count === 1 ? files : localPairs(files, type === "bam" ? ".bai" : ".tbi", type === "refbed")
    .find(pair => pair.length === count);
  if (!ordered) {
    throw new Error("Each index name must start with the full data filename. " + hint);
  }
  const name = ordered[0].name;
  if (sidecar.test(name) || (extension && !extension.test(name)) ||
      (track.isText && (bigWig.test(name) || bigBed.test(name) || /\.(bam|hic|g3d)$/i.test(name)))) {
    throw new Error(hint);
  }
  return ordered;
}
