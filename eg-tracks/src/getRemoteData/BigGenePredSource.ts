import { BigBed } from "@gmod/bbi";
import { BlobFile, RemoteFile } from "generic-filehandle2";
import { hprcContig, isHprcTrack } from "./hprcContig";
import { displayChrom } from "../geneSearch/sources";
import { ZOOM_REQUIRED } from "./trackFetchError";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";

export function openBigGenePred(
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

// The standard BigBed display reader reduces records to intervals. Gene
// rendering needs all BED12+8 columns, including the exon blocks in `rest`.
export default class BigGenePredSource {
  private readonly reader: BigBed;
  private readonly hprc: boolean;

  constructor(file: string | Blob, cache: RequestCache = "default") {
    this.reader = openBigGenePred(file, cache);
    this.hprc = isHprcTrack(file, "biggenepred");
  }

  async getData(loci: IChromosomeInterval[]) {
    // BigBed summaries do not contain transcripts. Bound unzoomed reads
    // instead of downloading a whole chromosome for a genome-wide view.
    if (loci.reduce((sum, { start, end }) => sum + end - start, 0) > 50_000_000) {
      throw new Error(ZOOM_REQUIRED);
    }
    const { fileType, fieldCount, refsByName } = await this.reader.getHeader();
    if (fileType !== "bigbed" || fieldCount < 20) {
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
      return { chr, data };
    }));
  }
}
