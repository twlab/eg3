import { BamFile } from "@gmod/bam";
import { BlobFile, RemoteFile } from "generic-filehandle";

/**
 * Daofeng switched to use @gmod/bam instead
 */

class BamSource {
  bam: any;
  header: any;
  private url: any;

  constructor(
    param,
    private readonly cache: RequestCache = "default",
    private readonly indexUrl?: string | null,
  ) {
    this.url = param;
    this.bam = null;
    if (typeof param === "string") {
      // Default cache mode: reuse the browser's HTTP cache to avoid refetching.
      this.bam = this.makeBam(cache);
    } else {
      // Local blob files: read straight from memory, no network requests.
      const baiFilehandle = new BlobFile(
        param.filter((f) => f.name.endsWith(".bai"))[0],
      );
      const bamFilehandle = new BlobFile(
        param.filter((f) => !f.name.endsWith(".bai"))[0],
      );
      this.bam = new BamFile({
        bamFilehandle,
        baiFilehandle,
      });
    }
    this.header = null;
  }

  private makeBam(cache: RequestCache): BamFile {
    const indexUrl = this.indexUrl ?? this.url + ".bai";
    return new BamFile({
      bamFilehandle: new RemoteFile(this.url, { overrides: { cache } }),
      baiFilehandle: new RemoteFile(indexUrl, { overrides: { cache } }),
    });
  }

  // Retry a failed cached read directly, with a fresh reader for this call.
  private async readWithCacheRetry<T>(
    read: (reader: BamFile) => Promise<T>,
  ): Promise<T> {
    try {
      return await read(this.bam);
    } catch (error) {
      if (typeof this.url !== "string" || this.cache === "reload") throw error;
      return read(this.makeBam("reload"));
    }
  }

  async getData(locusArr, basesPerPixel, options = {}) {
    return this.readWithCacheRetry(async (bam) => {
      // @gmod/bam memoizes the parsed header internally, so this is cheap after
      // the first call and also populates `indexToChr`.
      await bam.getHeader();
      const indexToChr = bam.indexToChr;
      if (!indexToChr) throw new Error("Missing BAM reference sequences.");
      const promises = locusArr.map((locus) =>
        bam.getRecordsForRange(locus.chr, locus.start, locus.end),
      );
      const dataForEachSegment = await Promise.all(promises);

      // Return one group per locus carrying the locus chr once, instead of
      // stamping chr onto every record. The chr is reattached when formatting.
      //
      // @gmod/bam records expose their fields lazily: a record's private `data`
      // cache starts as just `{ start }`, and cigar/end/name/seq/MD only appear
      // once you call the matching accessor. Materialize them here into a plain,
      // fully-populated object so downstream code (BamAlignment, and the
      // Redux/Immer-frozen screenshot path) gets a stable, serializable shape
      // instead of undefined fields. Dropping the live record also releases its
      // reference to the whole decompressed block buffer once we return.
      return locusArr.map((locus, index) => ({
        chr: locus.chr,
        data: dataForEachSegment[index].map((r: any) => ({
          _id: r._id,
          flags: r.flags,
          ref: indexToChr[r.get("seq_id")].refName,
          data: {
            start: r.get("start"),
            end: r.get("end"),
            cigar: r.get("cigar"),
            name: r.get("name"),
            seq: r.get("seq"),
            md: r.get("MD"),
          },
        })),
      }));
    });
  }
}

export default BamSource;
