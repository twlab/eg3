/* The graph panel's files made ahead (claude-memory PLAN-graph-files.md), read for a stretch of a
   contig: two bigBeds of sites (of 1 kb or more; of 50 bases or more) and a bigWig counting the
   smaller sites in bins of 128 bases. Hosted beside the database, or picked by the user. Only the
   blocks a stretch needs are read. */
import { BigBed, BigWig } from "@gmod/bbi";
import { BlobFile, RemoteFile } from "generic-filehandle2";
import type { GenericFilehandle } from "generic-filehandle2";

import type { FileSite, FileSites } from "./types";

/** A stretch wider than this is read from the file of sites of 1 kb or more: a whole chromosome
    has tens of thousands of sites of 50 bases or more, and a few thousand of 1 kb or more. */
export const WIDE_STRETCH_BP = 30_000_000;
/** The bins of the count file, in bases. */
const BIN = 128;
/** Spans a contig is read in for the ridge's scale. */
const SCALE_SPANS = 2000;

export interface GraphFileHandles {
  /** Sites of 1 kb or more. */
  large: GenericFilehandle;
  /** Sites of 50 bases or more. */
  sites: GenericFilehandle;
  /** Smaller sites, counted. */
  small: GenericFilehandle;
}

/** The three files' names for a database and a reference: `hprc.gbz.db` on CHM13 gives
    `hprc.CHM13.graph.large.bb`, `hprc.CHM13.graph.sites.bb` and `hprc.CHM13.graph.small.bw`. */
export function graphFileNames(database: string, reference: string): { large: string; sites: string; small: string } {
  const stem = database.replace(/\.gbz\.db$|\.db$/, "");
  return {
    large: `${stem}.${reference}.graph.large.bb`,
    sites: `${stem}.${reference}.graph.sites.bb`,
    small: `${stem}.${reference}.graph.small.bw`,
  };
}

/** The files beside a hosted database, by its address. */
export function hostedGraphFiles(databaseUrl: string, reference: string): GraphFileHandles {
  const url = new URL(databaseUrl);
  const names = graphFileNames(decodeURIComponent(url.pathname.split("/").pop() ?? ""), reference);
  const at = (name: string) => new RemoteFile(new URL(encodeURIComponent(name), url).href);
  return { large: at(names.large), sites: at(names.sites), small: at(names.small) };
}

/** The files among those a user picked, by the ends of their names; null when one of the three is
    missing or the names are for another reference. */
export function pickedGraphFiles(files: Iterable<File>, reference: string): GraphFileHandles | null {
  const ending = (end: string) => [...files].find((file) => file.name.endsWith(`.${reference}.graph.${end}`));
  const large = ending("large.bb");
  const sites = ending("sites.bb");
  const small = ending("small.bw");
  if (!large || !sites || !small) return null;
  return { large: new BlobFile(large), sites: new BlobFile(sites), small: new BlobFile(small) };
}

/** Reads stretches of one reference's files. */
export class GraphFiles {
  private large: BigBed;
  private sites: BigBed;
  private small: BigWig;
  /** A contig's length and the ridge's scale, read once. */
  private scales = new Map<string, Promise<{ length: number; low: number; high: number }>>();
  /** The most haplotypes any site read so far had: the top of the colour scale. */
  private haplotypes = 1;

  constructor(handles: GraphFileHandles) {
    this.large = new BigBed({ filehandle: handles.large });
    this.sites = new BigBed({ filehandle: handles.sites });
    this.small = new BigWig({ filehandle: handles.small });
  }

  /** Whether the three files are there and are what they should be: their headers are read. */
  async check(): Promise<boolean> {
    try {
      await Promise.all([this.large.getHeader(), this.sites.getHeader(), this.small.getHeader()]);
      return true;
    } catch {
      return false;
    }
  }

  /** A contig's length in the files; undefined for a contig they do not hold. */
  async lengthOf(contig: string): Promise<number | undefined> {
    const header = await this.small.getHeader();
    const id = header.refsByName[contig];
    return id === undefined ? undefined : header.refsByNumber[id]?.length;
  }

  /** Small sites a base over the whole contig at its 5th and 95th percentile: the ridge's scale,
      the same wherever the view is. */
  private scaleOf(contig: string) {
    let scale = this.scales.get(contig);
    if (!scale) {
      scale = (async () => {
        const length = (await this.lengthOf(contig)) ?? 0;
        if (!length) return { length: 0, low: 0, high: 0 };
        const rows = await this.small.getFeatures(contig, 0, length, { basesPerSpan: length / SCALE_SPANS });
        /* Sites a base of each span that has any, weighted alike: a row's score is its mean
           count a bin of 128 bases. */
        const perBase = rows.map((row) => (row.score ?? 0) / BIN).filter((n) => n > 0).sort((a, b) => a - b);
        if (!perBase.length) return { length, low: 0, high: 0 };
        const at = (share: number) => perBase[Math.min(perBase.length - 1, Math.floor(share * perBase.length))];
        return { length, low: at(0.05), high: at(0.95) };
      })();
      this.scales.set(contig, scale);
    }
    return scale;
  }

  /** The stretch [from, to) of a contig, for a drawing with `basesPerPixel` bases a pixel. */
  async read(contig: string, from: number, to: number, basesPerPixel: number): Promise<FileSites> {
    const scale = await this.scaleOf(contig);
    const a = Math.max(0, Math.floor(from));
    const b = Math.min(scale.length, Math.ceil(to));
    const empty: FileSites = { kind: "files", contig, from: a, to: Math.max(a, b), haplotypes: this.haplotypes, listedFrom: 50, sites: [], binStart: a, binBases: BIN, binCount: new Float32Array(0), ridgeLow: scale.low, ridgeHigh: scale.high };
    if (b <= a) return empty;
    const wide = b - a > WIDE_STRETCH_BP;
    /* Bins of at most half a pixel, never under the file's own 128 bases. */
    const binBases = Math.max(BIN, Math.floor(basesPerPixel / 2 / BIN) * BIN);
    const [rows, counts] = await Promise.all([
      (wide ? this.large : this.sites).getFeatures(contig, a, b),
      this.small.getFeatures(contig, a, b, binBases > BIN ? { basesPerSpan: binBases / 2 } : { scale: 1 }),
    ]);

    const sites: FileSite[] = [];
    for (const row of rows) {
      /* Every site that lies in the stretch or reaches into it: a long deletion that starts
         before the stretch is still drawn over it. */
      const rest = (row.rest ?? "").split("\t").map(Number);
      const site: FileSite = { from: row.start, to: row.end, size: rest[0], ways: rest[2], topBases: rest[3], topHaplotypes: rest[4], off: rest[5], straight: rest[6], present: rest[7], deleted: rest[8] };
      if (site.present > this.haplotypes) this.haplotypes = site.present;
      sites.push(site);
    }
    sites.sort((x, y) => x.from - y.from || x.to - y.to);

    /* The counts onto an even grid: a row holds its mean count a bin of 128 bases, so its sites
       are that times its bases over 128, shared out over the grid's bins by the bases in each. */
    const binStart = Math.floor(a / binBases) * binBases;
    const binCount = new Float32Array(Math.ceil((b - binStart) / binBases));
    for (const row of counts) {
      const score = row.score ?? 0;
      if (!(score > 0)) continue;
      const s = Math.max(row.start, a);
      const e = Math.min(row.end, b);
      if (e <= s) continue;
      const perBase = score / BIN;
      for (let bin = Math.floor((s - binStart) / binBases); bin < binCount.length; bin++) {
        const lo = Math.max(s, binStart + bin * binBases);
        const hi = Math.min(e, binStart + (bin + 1) * binBases);
        if (hi <= lo) break;
        binCount[bin] += perBase * (hi - lo);
      }
    }
    return { kind: "files", contig, from: a, to: b, haplotypes: this.haplotypes, listedFrom: wide ? 1000 : 50, sites, binStart, binBases, binCount, ridgeLow: scale.low, ridgeHigh: scale.high };
  }
}
