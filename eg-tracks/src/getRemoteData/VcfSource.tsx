import { BlobFile, RemoteFile } from "generic-filehandle";
import { TabixIndexedFile } from "@gmod/tabix";
import VCF from "@gmod/vcf";
import { chromAlias } from "./fetchFunctions";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";
import type { Variant } from "../components/GenomeView/TrackComponents/VcfComponents/Vcf";

type VcfOptions = { ensemblStyle?: boolean };
type PlacedVariant = Variant & { start: number; end: number };

class VcfSource {
  header: string | null;
  vcf: TabixIndexedFile;
  parser: VCF | null;
  url: string | File[];
  indexUrl: string | null;
  private chromNamingCache: boolean | null = null;
  constructor(
    url: string | File[],
    indexUrl: string | null = null,
    private readonly cache: RequestCache = "default",
  ) {
    this.url = url;
    this.indexUrl = indexUrl;
    if (Array.isArray(url)) {
      // Local blob files: read straight from memory, no network requests.
      this.vcf = new TabixIndexedFile({
        filehandle: new BlobFile(
          url.filter((f) => !f.name.endsWith(".tbi"))[0],
        ),
        tbiFilehandle: new BlobFile(
          url.filter((f) => f.name.endsWith(".tbi"))[0],
        ),
      });
    } else {
      // Default cache mode: reuse the browser's HTTP cache to avoid refetching.
      this.vcf = this.makeVcf(cache);
    }

    this.header = null;
    this.parser = null;
  }

  private makeVcf(cache: RequestCache): TabixIndexedFile {
    if (typeof this.url !== "string") {
      throw new Error("A remote VCF reader requires a URL.");
    }
    const indexUrl = this.indexUrl ?? this.url + ".tbi";
    return new TabixIndexedFile({
      filehandle: new RemoteFile(this.url, { overrides: { cache } }),
      tbiFilehandle: new RemoteFile(indexUrl, { overrides: { cache } }),
    });
  }

  // Retry a failed cached read directly, with a fresh reader for this call.
  private async readWithCacheRetry<T>(
    read: (reader: TabixIndexedFile) => Promise<T>,
  ): Promise<T> {
    try {
      return await read(this.vcf);
    } catch (error) {
      if (typeof this.url !== "string" || this.cache === "reload") throw error;
      return read(this.makeVcf("reload"));
    }
  }

  // Load (and cache, for the primary reader) the VCF header + parser.
  private async ensureHeaderParser(vcf: TabixIndexedFile) {
    if (vcf === this.vcf && this.parser) {
      return this.parser;
    }
    const header = await vcf.getHeader();
    const parser = new VCF({ header });
    if (vcf === this.vcf) {
      this.header = header;
      this.parser = parser;
    }
    return parser;
  }

  private async detectChromosomeNaming(
    vcf: TabixIndexedFile,
  ): Promise<boolean> {
    if (this.chromNamingCache !== null) {
      return this.chromNamingCache;
    }
    const names = await vcf.getReferenceSequenceNames();
    const firstChrom = names[0];
    if (!firstChrom) {
      this.chromNamingCache = false;
      return false;
    }
    this.chromNamingCache =
      !chromAlias[firstChrom] &&
      Object.values(chromAlias).some((aliases) => aliases.has(firstChrom));
    return this.chromNamingCache;
  }

  /** Returns one group of VCF records for each requested interval. */
  private async fetchSource(
    vcf: TabixIndexedFile,
    region: IChromosomeInterval[],
    options?: VcfOptions,
  ) {
    const parser = await this.ensureHeaderParser(vcf);
    const isEnsembl =
      options?.ensemblStyle ?? (await this.detectChromosomeNaming(vcf));
    const promises = region.map((locus) =>
      this._getDataInLocus(vcf, parser, locus, isEnsembl),
    );
    const dataForEachSegment = await Promise.all(promises);

    // Return one group per locus carrying the locus chr once, instead of
    // stamping CHROM onto every variant. The chr is reattached when formatting.
    return region.map((locus, index) => ({
      chr: locus.chr,
      data: dataForEachSegment[index],
    }));
  }

  async getData(
    region: IChromosomeInterval[],
    _basesPerPixel: number,
    options?: VcfOptions,
  ) {
    try {
      return await this.readWithCacheRetry((vcf) =>
        this.fetchSource(vcf, region, options),
      );
    } catch (error) {
      console.error("Error fetching VCF data:", error);
      throw error;
    }
  }

  async _getDataInLocus(
    vcf: TabixIndexedFile,
    parser: VCF,
    locus: IChromosomeInterval,
    isEnsembl: boolean,
  ) {
    const variants: PlacedVariant[] = [];
    let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
    if (chrom === "M") {
      chrom = "MT";
    }
    // Tabix takes zero-based, half-open bounds even for a one-based VCF.
    await vcf.getLines(chrom, locus.start, locus.end, (line) => {
      const variant: Variant = parser.parseLine(line);
      const start = variant.POS - 1;
      // Keep the parser's lazy SAMPLES getter on the original variant.
      variants.push(
        Object.assign(variant, { start, end: start + variant.REF.length }),
      );
    });

    return variants;
  }
}

export default VcfSource;
