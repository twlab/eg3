import type { ITrackModel } from "wuepgg3-track";
import { geneSearchUrls } from "wuepgg3-track/src/geneSearch/sources";
import { isFourDnBoundaryUrl } from "wuepgg3-track/src/getRemoteData/fourDnBoundaries";
import { BED_OR_TABIX, resolveTrackUrl } from "wuepgg3-track/src/getRemoteData/readerRequest";
import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { mapUrl } from "wuepgg3-track/src/models/TrackModel";

export type TrackFile = {
  url: string;
  role: "data" | "index" | "names";
  range: boolean;
};

// Mirror the file readers in fetchTypeMap and mainThreadReaders without
// bringing their decoders into Share. Services and unknown types are skipped.
const single = new Set([
  "bigwig", "boxplot", "dynseq", "biginteract", "bigbed", "bigbedcolor",
  "biggenepred", "rgbpeak", "jaspar", "repeatmasker", "rmskv2", "hic", "g3d",
]);
const composite = new Set(["matplot", "dynamic", "dynamicbed", "dynamiclongrange", "dynamichic"]);

function readerUrl(value: string) {
  try {
    return resolveTrackUrl(mapUrl(value) || value);
  } catch {
    // Preserve malformed addresses for the access check to report.
    return value;
  }
}

function filesForTrack(track: ITrackModel): TrackFile[] {
  const rawType = track.type || track.filetype;
  const type = typeof rawType === "string" ? rawType.toLowerCase() : "";
  if (composite.has(type)) {
    return Array.isArray(track.tracks) ? track.tracks.flatMap(filesForTrack) : [];
  }
  const indexed = BED_OR_TABIX.has(type) || type === "vcf" || type === "bam";
  if (!indexed && !single.has(type)) return [];
  if (typeof track.url !== "string" || !track.url) return [];

  const url = readerUrl(track.url);
  const index = typeof track.indexUrl === "string" && track.indexUrl;
  if (type === "bed" && !index && track.options?.unindexedBed === true && isFourDnBoundaryUrl(url)) {
    return [{ role: "data", url, range: false }];
  }

  const files: TrackFile[] = [{ role: "data", url, range: true }];
  if (indexed) {
    // File readers append to the whole URL. Do not strip a query string or
    // move a signature to another path. Explicit index URLs take precedence.
    const indexUrl = index ? readerUrl(index) : url + (type === "bam" ? ".bai" : ".tbi");
    files.push({ role: "index", url: indexUrl, range: false });
  }
  if (type === "refbed" && !track.isText) {
    const names = track.options?.searchIndex;
    if (typeof names === "string" && names) files.push({ role: "names", url: names, range: false });
  }
  if (type === "biggenepred" && !track.isText) {
    // Trix uses byte ranges in .ix and reads the .ixx directory in full.
    const names = track.options?.searchTrix;
    const directory = track.options?.searchTrixIndex ?? geneSearchUrls(track)?.indexUrl;
    if (typeof names === "string" && names) {
      files.push({ role: "names", url: names, range: true });
      if (typeof directory === "string" && directory) {
        files.push({ role: "names", url: directory, range: false });
      }
    }
  }
  return files;
}

// As in shareableView, even a single disconnected member excludes a group.
export function shareTrackFiles(track: ITrackModel): TrackFile[] {
  return isPortableTrack(track) ? filesForTrack(track) : [];
}
