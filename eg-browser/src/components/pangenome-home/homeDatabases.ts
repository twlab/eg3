/* ══════════════════════════════════════════════════════════════════════════
   The pangenomes the home page offers as cards.

   Each is a GBZ-base database hosted where anyone can open it, named the
   way eg3's genome configs name their tracks: its file name after the last
   / of the folder it is served from. It is read by range requests, so a
   card costs nothing until it is clicked.

   The counts are written here, not read: reading them means opening the
   file. Once a file is open the page shows what it read, and says in the
   console when a card's count is stale. Counted as homeLogic's countsOf
   counts: the haplotypes to pick from, the references apart.
   ══════════════════════════════════════════════════════════════════════════ */

const HOSTED_FOLDER = "https://wangcluster.wustl.edu/~cseng/scratch/";

export interface HomeDatabase {
  /** The card's name. */
  title: string;
  /** The file's name, which is also how a test finds the card. */
  file: string;
  url: string;
  haplotypes: number;
  references: string[];
  /** Where the page first looks in it: a reference, and a place on it. */
  place: { sample: string; contig: string; start: number; end: number };
}

export const HOME_DATABASES: HomeDatabase[] = [
  {
    title: "HPRC release 2",
    file: "hprc-v2.0-mc-chm13.gbz.db",
    haplotypes: 462,
    references: ["CHM13", "GRCh38"],
    place: { sample: "CHM13", contig: "chr17", start: 38_977_854, end: 38_980_355 },
  },
  {
    title: "MHC test graph",
    file: "mhc.gbz.db",
    haplotypes: 9,
    references: ["MHC-GRCh38"],
    place: { sample: "MHC-GRCh38", contig: "MHC", start: 4_073_860, end: 4_075_217 },
  },
].map((database) => ({
  ...database,
  url: new URL(database.file, HOSTED_FOLDER).href,
}));
