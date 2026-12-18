import { describe, expect, it, vi } from "vitest";
import type { ITrackModel } from "../types/track-container";
import { searchNames } from "./indexClient";
import { searchTracks, type SearchState } from "./query";
import { fromLocus } from "./refBed";
import {
  displayChrom, groupMatches, position, resolveRefBedUrls, searchSources, type Source,
} from "./sources";

vi.mock("./indexClient", () => ({ searchNames: vi.fn() }));

const base = "https://example.org/files/";
const track: ITrackModel = {
  type: "refbed", name: "Genes", url: base + "genes.gz", options: { searchIndex: base + "names.gz" },
  id: 1, metadata: {}, isSelected: false,
};
const source: Source = searchSources([track], "hg38")[0];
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

  it("groups a shared locus but keeps separate strands, chromosomes and same-track loci", () => {
    const second = { ...match, source: { ...source, label: "Other" } };
    const choices = groupMatches([
      match, { ...second, hit: { ...hit, start: 16, end: 34, geneId: "G2" } },
      { ...match, hit: { ...hit, start: 17, geneId: "G3" } },
      { ...second, hit: { ...hit, start: 34, end: 50 } },
      { ...second, hit: { ...hit, strand: "+" } },
      { ...second, chr: "chr18" },
      { ...second, hit: { ...hit, symbol: "TP35", rank: 4 } },
    ]);
    expect(choices).toHaveLength(5);
    expect(choices[0]).toMatchObject({ symbol: "TP53", start: 10, end: 34, chr: "chr17" });
    expect(choices[0].matches).toHaveLength(2);
    expect(choices[4].chr).toBe("chr18");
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

describe("multi-track gene search", () => {
  const tracks = Array.from({ length: 10 }, (_, i) => ({
    ...source, label: "Track " + i, namesUrl: source.namesUrl + i,
  }));
  it("reports partial results, bounds downloads, shares an index and isolates a failed host", async () => {
    let active = 0, peak = 0;
    const updates: SearchState[] = [];
    const search = vi.mocked(searchNames).mockReset().mockImplementation(async url => {
      peak = Math.max(++active, peak);
      await Promise.resolve();
      active--;
      if (url === tracks[2].namesUrl) throw new Error("Unavailable");
      return [hit];
    });
    const alias = { ...tracks[0], label: "Another release", url: base + "other.gz" };
    await searchTracks([...tracks, alias], { chr17: [] }, "TP53",
      new AbortController().signal, update => updates.push(update));
    expect(peak).toBe(2);
    expect(search).toHaveBeenCalledTimes(10);
    expect(updates[0].pending).toBeGreaterThan(0);
    const final = updates[updates.length - 1];
    expect(final.pending).toBe(0);
    expect(final.failed).toEqual(["Track 2"]);
    expect(final.choices).toHaveLength(1);
    expect(final.choices[0].matches.map(m => m.source.label)).toEqual([
      ...tracks.filter((_, i) => i !== 2).map(s => s.label), alias.label,
    ]);
    expect(final.choices[0].matches).toContain(updates[0].choices[0].matches[0]);
  });

  it("does not queue new work or publish stale results after cancellation", async () => {
    const search = vi.mocked(searchNames).mockReset().mockResolvedValue([hit]);
    const ctrl = new AbortController();
    const update = vi.fn();
    const pending = searchTracks(tracks, { chr17: [] }, "TP53", ctrl.signal, update);
    ctrl.abort();
    await pending;
    expect(search).toHaveBeenCalledTimes(2);
    expect(update).not.toHaveBeenCalled();
  });
});
