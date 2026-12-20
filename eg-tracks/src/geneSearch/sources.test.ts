import { describe, expect, it, vi } from "vitest";
import type { ITrackModel } from "../types/track-container";
import { preloadNames, searchNames } from "./indexClient";
import { referenceGenes, scheduleGeneIndex, searchTrack } from "./query";
import { fromLocus, matchesTranscript } from "./refBed";
import {
  displayChrom, geneSearchTabs, position, preferredGeneIndex, resolveRefBedUrls, sameLocus, searchSources,
} from "./sources";

vi.mock("./indexClient", () => ({ searchNames: vi.fn(), preloadNames: vi.fn() }));

const base = "https://example.org/files/";
const track: ITrackModel = {
  type: "refbed", name: "Genes", url: base + "genes.gz", options: { searchIndex: base + "names.gz" },
  id: 1, metadata: {}, isSelected: false,
};
const source = searchSources([track], "hg38")[0];
const hit = {
  symbol: "TP53", chrom: "17", strand: "-", start: 10, end: 30,
  matched: "TP53", geneId: "G1", rank: 0,
};
const match = { source, hit, chr: "chr17" };

describe("searchable annotation tracks", () => {
  it("resolves all paths from the hub and preserves existing options", () => {
    const relative = {
      ...track, url: "../genes.gz", indexUrl: "data/test.tbi",
      options: { color: "red", searchIndex: "genes.names.gz" },
    };
    const resolved = resolveRefBedUrls(relative, base + "release/hub.json");
    expect(resolved.url).toBe(track.url);
    expect(resolved.indexUrl).toBe(base + "release/data/test.tbi");
    expect(resolved.options).toEqual({ color: "red", searchIndex: base + "release/genes.names.gz" });
    expect(relative.url).toBe("../genes.gz");
  });

  it("excludes other genomes, unsafe URLs, text, unindexed and duplicate tracks", () => {
    const tracks = [
      track, { ...track, id: 2 }, { ...track, metadata: { genome: "mm10" } },
      { ...track, options: {} }, { ...track, isText: true }, { ...track, type: "bed" },
      { ...track, options: { searchIndex: "data:text/plain,local" } },
      { ...track, genome: "my-assembly-id", url: base + "v2.gz" },
    ];
    expect(searchSources(tracks, "hg38")).toEqual([{
      label: "Genes", url: track.url, indexUrl: track.url + ".tbi", namesUrl: base + "names.gz",
    }]);
    expect(searchSources(tracks, "custom", "my-assembly-id").map(s => s.label))
      .toEqual(["Genes", "Genes (2)"]);
  });

  it("preserves native Tabix contigs while displaying the current assembly name", () => {
    expect(displayChrom("17", { chr17: [] })).toBe("chr17");
    expect(displayChrom("chr17", { "17": [] })).toBe("17");
    expect(displayChrom("MT", { chrM: [] })).toBe("chrM");
    expect(displayChrom("chr19", { chr17: [] })).toBeUndefined();
    expect(position("chr17", 0, 30)).toBe("chr17:1-30");
  });

  it("keeps the selected locus only for a unique compatible match in the next tab", () => {
    const other = { symbol: hit.symbol, rank: 0,
      match: { ...match, hit: { ...hit, start: 14, end: 34, geneId: "G2" } } };
    const wrongChr = { ...other, match: { ...match, chr: "chr18" } };
    const wrongStrand = { ...other, match: { ...match, hit: { ...hit, strand: "+" } } };
    const disjoint = { ...other, match: { ...match, hit: { ...hit, start: 30, end: 45 } } };
    expect(sameLocus(match, [other, wrongChr, wrongStrand, disjoint])).toBe(other);
    expect(sameLocus(match, [other, { ...other, match }])).toBeUndefined();
    expect(sameLocus(match, [wrongChr, disjoint])).toBeUndefined();
  });

  it("prioritizes the MANE transcript matched by either accession or protein ID", () => {
    const fields = { "Ensembl gene": "G1", "Ensembl id": "ENST3.1", "NCBI id": "NM_2.2",
      "Ensembl protein": "ENSP1.2", "NCBI protein": "NP_2.3", "NCBI gene": "GeneID:5" };
    const row = "17\t11\t29\t12\t20\t-\tTP53\tNM_2.2\tcoding\t11,22\t16,29\t";
    const transcript = fromLocus(row + JSON.stringify({ ...fields, maneStat: "MANE Select" }), match)!;
    for (const term of ["NM_2.2", "enst3.1", "ENSP1.2", "NP_2.3"]) {
      expect(matchesTranscript(transcript, term)).toBe(true);
    }
    for (const term of ["G1", "GeneID:5", "TP53", "NM_2.1", "ENST3.2"]) {
      expect(matchesTranscript(transcript, term)).toBe(false);
    }
    expect(matchesTranscript(fromLocus(row + JSON.stringify(fields), match)!, "ENST3.1")).toBe(false);
  });

  it("keeps all transcripts of a locus and rejects overlapping unrelated genes", () => {
    const row = "17\t11\t29\t12\t20\t-\tTP53\tTX.1\tcoding\t11,22\t16,29\tGene ID:G1 type:test";
    expect(fromLocus(row, match)).toMatchObject({
      id: "TX.1", name: "TP53", collection: "Genes", locus: { chr: "chr17", start: 11, end: 29 },
    });
    expect(fromLocus(row.replace("TX.1", "TX.2").replace(/Gene ID:.*/, '{"Ensembl gene":"G1"}'), match)?.id)
      .toBe("TX.2");
    for (const invalid of ["G1", "TP53", "17", "-", "11"]) {
      expect(fromLocus(row.replace(invalid, "0"), match)).toBeUndefined();
    }
  });
});

describe("annotation tabs", () => {
  const catalog = {
    Ruler: [{ type: "ruler" }],
    Genes: {
      Unindexed: [{ name: "legacy", filetype: "geneAnnotation" }, { ...track, options: {} }],
      Broken: [{ ...track, options: { searchIndex: "bad" } }, { ...track, genome: "mm10" }],
      Releases: Array.from({ length: 10 }, (_, i) => [{
        name: "Release " + i, filetype: "refBed", url: base + i + ".gz",
        options: { searchIndex: base + i + ".names.tsv.gz" },
      }]),
    },
  };

  it("uses catalog order even for hidden tracks and appends unique displayed files", () => {
    const duplicate = { ...track, ...catalog.Genes.Releases[2][0] };
    const tabs = geneSearchTabs(catalog, [track, duplicate], "hg38");
    expect(tabs).toHaveLength(12);
    expect(tabs[0].label).toBe("Release 0");
    expect(tabs[10].label).toBe("Genes");
    expect(tabs[11].source).toBeUndefined();
    expect(preferredGeneIndex(catalog, "hg38")).toBe(base + "0.names.tsv.gz");
    expect(geneSearchTabs(catalog, [], "hg38")[0].source?.namesUrl).toBe(preferredGeneIndex(catalog, "hg38"));
  });

  it("offers no search for empty or display-only catalogs, even if a track is named refGene", () => {
    const display = { ...track, name: "refGene", options: {} };
    expect(preferredGeneIndex({}, "rn4")).toBeUndefined();
    expect(geneSearchTabs({ Genes: [] }, [], "danRer7")).toEqual([]);
    expect(geneSearchTabs({ Genes: [display] }, [display], "rn4")).toEqual([]);
    expect(geneSearchTabs({ Genes: catalog.Genes.Broken }, [], "hg38")).toEqual([]);
  });

  it("offers a reference source only for the matching assembly and keeps its default ahead of hubs", () => {
    const api = { ...track, type: "geneannotation", name: "refGene", url: "", options: {} };
    const reference = { label: "Reference genes" };
    expect(geneSearchTabs({}, [api, track], "hg19")[0]).toEqual(reference);
    expect(geneSearchTabs(undefined, [], "hg19", undefined, false, [api])).toEqual([reference]);
    expect(geneSearchTabs({ Genes: [{ name: "Genes", filetype: "geneAnnotation" }] }, [], "hg19"))
      .toEqual([reference]);
    expect(geneSearchTabs({ Genes: [{ ...api, apiConfig: { genome: "mm10" } }] },
      [{ ...api, genome: "mm10" }], "hg19")).toEqual([]);
  });

  it("keeps the algae service alias separate from file and catalog identities", async () => {
    const genome = "Creinhardtii5.6";
    const alias = "Creinhardtii506";
    const api = { name: "PhytozomeGene", filetype: "geneAnnotation", apiConfig: { genome: alias } };
    const file = { ...track, genome };
    expect(geneSearchTabs([file, api], [], genome).map(tab => tab.label))
      .toEqual(["Genes", "Reference genes"]);
    expect(geneSearchTabs([file, api], [], "hg38")).toEqual([]);
    expect(searchSources([{ ...file, genome: alias }], genome)).toEqual([]);
    const fetch = vi.fn(async (_url: URL) => new Response("[]"));
    vi.stubGlobal("fetch", fetch);
    try {
      for (const assembly of [genome, alias, "hg38"]) {
        await referenceGenes(assembly, "Cre01", false, new AbortController().signal);
      }
      expect(fetch.mock.calls.map(([url]) => url.pathname)).toEqual([
        "/v3/Creinhardtii506/genes/queryName", "/v3/Creinhardtii506/genes/queryName",
        "/v3/hg38/genes/queryName",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports file-only catalogs and displayed indexes without a reference tab or a hub preload", () => {
    const file = { label: "Genes", source };
    expect(geneSearchTabs({ Genes: [track] }, [], "rn4")).toEqual([file]);
    expect(preferredGeneIndex({}, "rn4")).toBeUndefined();
    expect(geneSearchTabs({}, [track], "rn4")).toEqual([file]);
    expect(geneSearchTabs(catalog, [track], "custom", "id", true).every(t => t.source)).toBe(true);
    expect(geneSearchTabs(null, [track], "custom", "id", true)).toEqual([file]);
    expect(geneSearchTabs(undefined, [], "custom", "id", true)).toEqual([]);
  });

  it("preloads one preferred file on idle and cancels on a genome change", () => {
    const requestIdleCallback = vi.fn();
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal("window", { requestIdleCallback, cancelIdleCallback });
    const preload = vi.mocked(preloadNames).mockResolvedValue(undefined);
    try {
      const stop = scheduleGeneIndex(preferredGeneIndex(catalog, "hg38")!);
      expect(preload).not.toHaveBeenCalled();
      requestIdleCallback.mock.calls[0][0]();
      expect(preload).toHaveBeenCalledExactlyOnceWith(base + "0.names.tsv.gz", expect.any(AbortSignal));
      expect(searchNames).not.toHaveBeenCalled();
      stop();
      expect(cancelIdleCallback).toHaveBeenCalledOnce();
      expect(preload.mock.calls[0][1].aborted).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("searches only the chosen tab and keeps separate matching chromosomes", async () => {
    const search = vi.mocked(searchNames).mockResolvedValue([
      { ...hit, chrom: "Y" }, { ...hit, chrom: "X" }, { ...hit, chrom: "absent" },
    ]);
    const tabs = geneSearchTabs(catalog, [], "hg38");
    const ctrl = new AbortController();
    const found = await searchTrack(tabs[8].source!, { chrX: [], chrY: [] }, "tp53", ctrl.signal);
    expect(search).toHaveBeenCalledExactlyOnceWith(base + "8.names.tsv.gz", "tp53", ctrl.signal);
    expect(found.map(item => item.match?.chr)).toEqual(["chrX", "chrY"]);
  });
});
