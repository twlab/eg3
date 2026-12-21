import { describe, expect, it } from "vitest";
import GenomeSerializer from "wuepgg3-track/src/genome-hub/GenomeSerializer";
import { isSiteAssemblyId, parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";
import { assemblyFiles, buildAssembly, parseAssemblyText, suggestAssemblyId } from "./assemblyBuilder";

describe("assembly and annotation selection", () => {
  const fasta = new File([], "assembly.fa");
  const index = new File([], "assembly.fa.fai");
  const annotation = new File([], "genes.gtf");
  const sizes = new File([], "chrom.sizes");

  it("keeps the single-file path for plain FASTA, index-only and sizes", () => {
    for (const data of [fasta, index, sizes]) {
      for (const picked of [[data, annotation], [annotation, data]]) {
        const result = assemblyFiles(picked);
        expect(result.data).toBe(data);
        expect(result.annotation).toBe(annotation);
        expect(result.reference).toBeUndefined();
      }
    }
  });

  it.each([".gtf", ".GFF3", ".gff", ".GTF.GZ", ".gff3.gz", ".gff.gz"])("keeps a supplied index with %s", suffix => {
    const genes = new File([], "annotation" + suffix);
    const result = assemblyFiles([index, genes, fasta]);
    expect(result.data).toBe(index);
    expect(result.annotation).toBe(genes);
    expect(result.reference?.fasta).toBe(fasta);
    expect(result.reference?.index).toBe(index);
  });

  it("separates a gzipped annotation from BGZF data and both indexes", () => {
    const bgzf = new File([], "ref.fa.gz");
    const fai = new File([], "ref.fa.gz.fai");
    const gzi = new File([], "ref.fa.gz.gzi");
    const genes = new File([], "example.gff3.gz");
    const result = assemblyFiles([gzi, genes, bgzf, fai]);
    expect(result.annotation).toBe(genes);
    expect(result.reference?.gzi).toBe(gzi);
    expect(result.reference?.fasta).toBe(bgzf);
    expect(result.data).toBe(fai);
  });

  it("rejects missing or ambiguous inputs before indexing", () => {
    expect(() => assemblyFiles([annotation])).toThrow(/Include a FASTA/);
    expect(() => assemblyFiles([annotation, fasta, new File([], "second.gff")])).toThrow(/one GTF/);
    expect(() => assemblyFiles([fasta, sizes, annotation])).toThrow(/one FASTA/);
    expect(() => assemblyFiles([index, index, fasta])).toThrow(/one FASTA/);
  });
});

describe("sequence imports", () => {
  it("preserves order and exact IDs, including punctuation and case", () => {
    expect(parseAssemblyText("\uFEFF# size file\r\n\r\nHG002#1#contig-42\t7\r\n  chrX    5\nchrx 401\n")).toEqual({
      format: "sizes",
      chromosomes: [
        { name: "HG002#1#contig-42", length: 7 },
        { name: "chrX", length: 5 },
        { name: "chrx", length: 401 },
      ],
      total: 413,
    });
  });

  it("reads a FASTA index and discards its layout information", () => {
    expect(parseAssemblyText("NC_045512.2\t29903\t19\t60\t62\nalt-2 1 30932 1 1")).toEqual({
      format: "fai",
      chromosomes: [{ name: "NC_045512.2", length: 29903 }, { name: "alt-2", length: 1 }],
      total: 29904,
    });
  });

  it("keeps sequence names starting with # alongside comments", () => {
    const { chromosomes } = parseAssemblyText("# comment\nchr1\t42\t5\t42\t43\n#scaffold\t1200\t55\t60\t61");
    expect(chromosomes.map(c => c.name)).toEqual(["chr1", "#scaffold"]);
  });

  it("reports the original line even after comments or empty lines", () => {
    expect(() => parseAssemblyText(" # heading\r\nchr1 123\r\n\r\nchr1 456")).toThrow(/Line 4: Duplicate.*chr1/);
    expect(() => parseAssemblyText("\n# nothing\n")).toThrow(/at least one/);
    expect(() => parseAssemblyText(">chr1 42\nAA")).toThrow(/Line 1:.*\.fai/);
  });

  it.each([
    "chr1", "chr2 1 5", "chr2 100 1 30 31 44", "chr2 10 0 5 6", "chr2\t\t5", "\t5\t7", "chr2\t4\t",
    "chr 2\t100", "chr:2 100", "constructor 1", "__proto__ 1", "prototype 1",
    "chr2 0", "chr2 -1", "chr2 1e3", "chr2 4.5", "chr2 1,001", "chr2 9007199254740992",
    "chr2 9007199254740991",
  ])("rejects an unsafe size, name or mixed format in %s", line => {
    expect(() => parseAssemblyText("chr1 120\n" + line)).toThrow(/Line 2:/);
  });

  it.each([
    "chr2 80 q 80 81", "chr2 80 -1 80 81", "chr2 80 1 0 1", "chr2 80 1 80 79",
    "chr2 80 9007199254740992 80 81", "chr2\t80\t\t80\t81", "chr2 80",
  ])("rejects malformed FASTA index rows in %s", line => {
    expect(() => parseAssemblyText("chr1 120 8 60 61\n" + line)).toThrow(/Line 2:/);
  });
});

describe("assembly IDs", () => {
  it.each([
    ["Sample 1.chrom.sizes", "Sample-1"], ["v2.chrom.sizes.txt", "v2"], ["foo.sizes", "foo"],
    ["X.fa.bgz.fai", "X"], ["Y.fa.bgzf.fai", "Y"],
    ["Dog.FASTA.FAI", "Dog"], ["GCA_123.4.fa.gz.fai", "GCA_123.4"], ["Plant.fna.fai", "Plant"],
    ["chrom.sizes", "assembly"], ["index.fai", "assembly"], ["__proto__.fai", "proto__"],
  ])("suggests an editable ID for %s", (name, expected) => {
    expect(suggestAssemblyId(name)).toBe(expected);
  });

  it("gives even unusual filenames a usable ID", () => {
    for (const name of ["", "    ", "x".repeat(500), "constructor", "🧬.fai", "--_A.1.fai"]) {
      expect(isSiteAssemblyId(suggestAssemblyId(name))).toBe(true);
    }
  });
});

describe("custom assembly", () => {
  const contig = "HG002#1#contig-42";
  const { chromosomes } = parseAssemblyText("NC_045512.2 200\n" + contig + " 14321");
  const build = (start: string, end: string) => buildAssembly(" My_assembly.1 ", chromosomes, contig, start, end);

  it("round trips through custom JSON import with one-based inclusive coordinates and a ruler", () => {
    const assembly = JSON.parse(JSON.stringify(build("1,234", "14,321")));
    expect(assembly.id).toBe("My_assembly.1");
    expect(assembly.name).toBe(assembly.id);
    expect(assembly.defaultRegion).toBe(contig + ":1234-14321");
    expect(assembly.defaultTracks).toEqual([{ type: "ruler", name: "Ruler" }]);
    expect(assembly.annotationTracks.Ruler).toEqual(assembly.defaultTracks);
    expect(assembly).not.toHaveProperty("twoBitURL");
    expect(GenomeSerializer.validateGenomeObject(assembly).valid).toBe(true);
    const config = GenomeSerializer.deserialize(assembly);
    expect(config.navContext.parse(config.defaultRegion)).toMatchObject({ start: 200 + 1233, end: 200 + 14321 });
    expect(parseSiteGenome(assembly, assembly.id).defaultRegion).toBe(assembly.defaultRegion);
  });

  it("accepts a single base at either boundary", () => {
    expect(build("1", "1").defaultRegion).toBe(contig + ":1-1");
    const config = GenomeSerializer.deserialize(build("14321", "14,321"));
    expect(config.navContext.parse(config.defaultRegion)).toMatchObject({ start: 14520, end: 14521 });
  });

  it.each(["", "my genome", "my/genome", ".name", "constructor", "index", "__proto__", "a".repeat(129)])(
    "rejects invalid assembly ID %s",
    id => expect(() => buildAssembly(id, chromosomes, contig, "1", "1")).toThrow(/assembly ID/),
  );

  it("requires a starting sequence from this assembly", () => {
    expect(() => buildAssembly("test", chromosomes, "chr1", "1", "10")).toThrow(/sequence/);
  });

  it.each([
    ["", "10"], ["0", "1"], ["1", "-10"], ["0.1", "1"], ["1", "10,"], ["1", "1,23"],
    ["2", "1"], ["1", "14322"], ["1", "9007199254740992"], ["1", "1e4"],
  ])("rejects an invalid range %s to %s", (start, end) => {
    expect(() => build(start, end)).toThrow(/start|end/i);
  });
});
