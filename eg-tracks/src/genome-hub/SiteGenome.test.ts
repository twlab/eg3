import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { allGenomes, genomeNameToConfig } from "../models/genomes/allGenomes";
import GenomeSerializer from "./GenomeSerializer";
import { isSiteAssemblyId, parseCatalogReplacement, parseSiteGenome } from "./SiteGenome";

const id = "GCA_030020305.1";
const contig = "JASCQS010000001.1";
const base = {
  id,
  chromosomes: [{ name: "chr0", length: 200 }, { name: contig, length: 652380084 }],
  defaultRegion: contig + ":217423001-217433000",
};

describe("site assembly validation", () => {
  it("accepts all built-in IDs and rejects reserved keys and paths", () => {
    for (const config of allGenomes) expect(isSiteAssemblyId(config.genome.getName())).toBe(true);
    expect(isSiteAssemblyId("a".repeat(128))).toBe(true);
    for (const invalid of [null, 5, "", "index", "prototype", "constructor", "toString", "__proto__",
      "../other", "/hg38", "a#frag", "a?query", "a%2Fb", "a".repeat(129)]) {
      expect(isSiteAssemblyId(invalid)).toBe(false);
    }
  });

  it("opens a minimal assembly on the intended contig with a ruler", () => {
    const config = parseSiteGenome(base, id);
    expect(config.navContext.parse(config.defaultRegion)).toMatchObject({
      start: 200 + 217423000, end: 200 + 217433000,
    });
    expect(config.defaultTracks.map(t => t.type)).toEqual(["ruler"]);
    expect(config.annotationTracks).toEqual({});
    expect(config.publicHubList).toEqual([]);
    expect(config.twoBitURL).toBe("");
  });

  it.each([["hg19", "GRCh37", "GRCh38"], ["hg38", "GRCh38", "GRCh37"]])(
    "inherits %s SNP search only for compatible legacy site files",
    (name, assembly, other) => {
      const bundled = genomeNameToConfig[name];
      const { snpSearch, ...legacy } = JSON.parse(JSON.stringify(GenomeSerializer.serialize(bundled)));
      expect(snpSearch).toEqual({ species: "human", assembly });
      expect(parseSiteGenome(legacy, bundled).snpSearch).toEqual(snpSearch);
      expect(parseSiteGenome(legacy, name).snpSearch).toBeUndefined();
      expect(GenomeSerializer.deserialize(legacy).snpSearch).toBeUndefined();
      const disabled = parseSiteGenome({ ...legacy, snpSearch: false }, bundled);
      expect(GenomeSerializer.serialize(disabled).snpSearch).toBe(false);
      const wrong = { ...legacy, snpSearch: { species: "human", assembly: other } };
      expect(() => parseSiteGenome(wrong, bundled)).toThrow(/snpSearch/);
      expect(GenomeSerializer.deserialize(wrong).snpSearch).toBeUndefined();
    },
  );

  it("checks ordered chromosome identities without loading a second copy of the genome", async () => {
    const config = genomeNameToConfig.hg38;
    const original = GenomeSerializer.serialize(config);
    const { snpSearch, ...data }: typeof original = JSON.parse(JSON.stringify(original));
    const pairs = data.chromosomes.map(c => [c.name, c.length]);
    const expected = {
      id: "hg38", snpSearch, extraBands: [],
      chromosomes: createHash("sha256").update(JSON.stringify(pairs)).digest("hex"),
    };
    const restored = await parseCatalogReplacement(data, expected);
    expect(restored.snpSearch).toEqual(snpSearch);
    expect((await parseCatalogReplacement({ ...data, snpSearch: false }, expected)).snpSearch).toBe(false);
    for (const chromosomes of [
      data.chromosomes.slice().reverse(),
      data.chromosomes.map(c => ({ ...c, length: c.length + 1 })),
      [...data.chromosomes, { name: "extra", length: 1 }],
    ]) {
      await expect(parseCatalogReplacement({ ...data, chromosomes }, expected)).rejects.toThrow(/chromosome/);
    }
    await expect(parseCatalogReplacement({ ...data, twoBitURL: "" }, expected)).rejects.toThrow(/twoBit/);
    await expect(parseCatalogReplacement({ ...data, name: "hg19" }, expected)).rejects.toThrow(/identity/);
  });

  it("retains validated public FASTA links and rejects ambiguous sequence sources", () => {
    const url = "https://data.example.org/ref.fa.gz";
    const publicFasta = { url, fai: url + ".fai", gzi: url + ".gzi" };
    const config = parseSiteGenome({ ...base, publicFasta }, id);
    expect(config.publicFasta).toEqual(publicFasta);
    const genome = GenomeSerializer.serialize(config);
    expect(genome.publicFasta).toEqual(publicFasta);
    expect(GenomeSerializer.deserialize(genome).publicFasta).toEqual(publicFasta);
    expect(() => parseSiteGenome({ ...base, publicFasta, twoBitURL: url + ".2bit" }, id)).toThrow(/publicFasta/);
    for (const bad of [null, { url: "file:///local" }, { url, fai: url + "?token=secret" }, { url, handle: {} }]) {
      expect(() => parseSiteGenome({ ...base, publicFasta: bad }, id)).toThrow(/publicFasta/);
    }
    // Legacy uploads can still open without contacting an unchecked address.
    expect(GenomeSerializer.deserialize({ ...genome, publicFasta: { url: url + "?token=x" } }).publicFasta).toBeUndefined();
  });

  it("preserves an explicitly enabled species on a new assembly", () => {
    const snpSearch = { species: "mus_musculus", assembly: "GRCm39" };
    const config = parseSiteGenome({ ...base, snpSearch }, id);
    expect(GenomeSerializer.serialize(config).snpSearch).toEqual(snpSearch);
    expect(() => parseSiteGenome({ ...base, snpSearch: { ...snpSearch, url: "https://other" } }, id))
      .toThrow(/snpSearch/);
  });

  it("round trips a stable accession when the optional name is a species label", () => {
    const resource = "https://data.example.org/assembly/";
    const genes = {
      type: "refbed", name: "Genes", url: resource + "genes.gz",
      options: { searchIndex: resource + "genes.gz.names.tsv.gz" },
    };
    const genome = {
      ...base, name: "African savanna elephant", twoBitURL: resource + "genome.2bit",
      annotationTracks: { Genes: [genes] }, defaultTracks: [genes],
    };
    const config = parseSiteGenome(genome, id);
    expect(config.genome.getName()).toBe(id);
    expect(GenomeSerializer.serialize(config)).toMatchObject({ ...genome, name: id });
    expect(genome.name).toBe("African savanna elephant");
  });

  it("validates public bigGenePred search resources without requiring them for display", () => {
    const bb = { name: "Genes", type: "biggenepred", url: "https://example.org/genes.bb" };
    const parse = (options: object) => parseSiteGenome({ ...base, defaultTracks: [{ ...bb, options }] }, id);
    const searchTrix = "https://example.org/genes.ix";
    expect(() => parse({})).not.toThrow();
    expect(() => parse({ searchTrix })).not.toThrow();
    expect(() => parse({ searchTrix: searchTrix + "?v=1", searchTrixIndex: searchTrix + "x?v=1" })).not.toThrow();
    for (const options of [{ searchTrix: searchTrix + "?v=1" }, { searchTrixIndex: searchTrix + "x" },
      { searchTrix, searchTrixIndex: "file:///local" }, { searchTrix: "https://user@host/names.ix" }]) {
      expect(() => parse(options)).toThrow();
    }
  });

  it("rejects incompatible IDs, chromosomes, coordinates and resources", () => {
    const band = { chrom: "chr0", name: "p", chromStart: 0, chromEnd: 201, gieStain: "gneg" };
    const bed = { name: "Intervals", type: "bed", url: "https://example.org/features.gz" };
    for (const change of [
      { id: "another" }, { name: 100 }, { chromosomes: [] },
      { chromosomes: [...base.chromosomes, base.chromosomes[0]] },
      ...["", "__proto__", "constructor", "chr 2", "chr2:1-2"].map(name => ({
        chromosomes: [...base.chromosomes, { name, length: 42 }],
      })),
      ...[0, -1, 1.5, "2", Number.MAX_SAFE_INTEGER].map(length => ({
        chromosomes: [...base.chromosomes, { name: "chr2", length }],
      })),
      ...["chr0", "chr0:10-1", "chr0:1-201", "unknown:1-3", "chr0:0-0"].map(defaultRegion => ({
        defaultRegion,
      })),
      { cytobands: { chr0: [band] } }, { cytobands: { unknown: [] } },
      { twoBitURL: "file:///local" }, { twoBitURL: "https://user:pass@example.org/data" },
      { defaultTracks: [{ ...bed, indexUrl: "http://example.org/features.gz.tbi" }] },
      { defaultTracks: [{ ...bed, metadata: JSON.parse('{"__proto__":{}}') }] },
      { annotationTracks: { Genes: [{ ...bed, options: { searchIndex: "bad" } }] } },
      { publicHubList: [{ collection: "Test", name: "Example", url: "/relative" }] },
    ]) expect(() => parseSiteGenome({ ...base, ...change }, id)).toThrow();
  });

  it("still requires a complete, compatible replacement for bundled assemblies", () => {
    const original = parseSiteGenome({ ...base, twoBitURL: "https://example.org/ref.2bit" }, id);
    const full = JSON.parse(JSON.stringify(GenomeSerializer.serialize(original)));
    expect(parseSiteGenome(full, original).genome.getName()).toBe(id);
    expect(() => parseSiteGenome(base, original)).toThrow();
    expect(() => parseSiteGenome({ ...full, name: "Different" }, original)).toThrow();
    expect(() => parseSiteGenome({ ...full, chromosomes: [...full.chromosomes].reverse() }, original)).toThrow();
  });
});
