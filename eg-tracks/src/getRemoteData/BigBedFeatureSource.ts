import { BigBed } from "@gmod/bbi";
import { BlobFile, RemoteFile } from "generic-filehandle2";
import { rgbPeak } from "../models/RgbPeak";
import { hprcContig, isHprcTrack } from "./hprcContig";
import { displayChrom } from "../geneSearch/sources";
import { ZOOM_REQUIRED } from "./trackFetchError";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";

export function openBigBed(
  file: string | Blob,
  cache: RequestCache = "default",
): BigBed {
  const filehandle = typeof file === "string"
    ? new RemoteFile(file, {
        overrides: { cache, credentials: "omit" },
        async fetch(input, init) {
          const response = await globalThis.fetch(input, init);
          // RemoteFile accepts a full response to its first header request.
          // Cancel it before buffering a potentially large annotation file.
          if (response.status === 200) {
            await response.body?.cancel();
            throw new Error("fetch returned status 200, expected 206");
          }
          return response;
        },
      })
    : new BlobFile(file);
  return new BigBed({ filehandle });
}

// BigBed zoom summaries lose per-record scores, colors and exon blocks.
// Both rgbpeak and bigGenePred need the original rows at every scale.
export default class BigBedFeatureSource {
  private readonly reader: BigBed;
  private readonly hprc: boolean;

  constructor(
    file: string | Blob,
    private readonly type: "biggenepred" | "rgbpeak",
    cache: RequestCache = "default",
  ) {
    this.reader = openBigBed(file, cache);
    this.hprc = type === "biggenepred" && isHprcTrack(file, type);
  }

  async getData(loci: IChromosomeInterval[]) {
    // Bound unzoomed reads instead of downloading a whole chromosome.
    if (loci.reduce((sum, { start, end }) => sum + end - start, 0) > 50_000_000) {
      throw new Error(ZOOM_REQUIRED);
    }
    const { fileType, fieldCount, definedFieldCount, refsByName } = await this.reader.getHeader();
    if (this.type === "rgbpeak") {
      if (fileType !== "bigbed" || fieldCount < 5 || definedFieldCount < 5) {
        throw new Error("Expected a bigBed file with a BED score in column 5.");
      }
    } else if (fileType !== "bigbed" || fieldCount < 20) {
      throw new Error("Expected a bigGenePred file with BED12+8 fields.");
    }
    return Promise.all(loci.map(async ({ chr, start, end }) => {
      // Query the file's native name, then place the results on the requested
      // assembly contig. Exact matches take precedence over chr/MT aliases.
      const ref = this.hprc ? hprcContig(chr, refsByName) : displayChrom(chr, refsByName);
      if (!ref) return { chr, data: [] };
      const records = await this.reader.getFeatures(ref, start, end);
      // A BigBed block can span contigs. GMOD filters by start/end within
      // the block, so also require the indexed chromosome ID.
      const data = records.filter(record => record.chromId === refsByName[ref]);
      return {
        chr,
        data: this.type === "rgbpeak" ? data.map(record => rgbPeak(record, definedFieldCount)) : data,
      };
    }));
  }
}
