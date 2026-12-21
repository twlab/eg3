import { describe, expect, it } from "vitest";
import { createParser } from "./parse";

function read(...lines: string[]) {
  const parser = createParser();
  lines.forEach(line => parser.push(line));
  return parser.finish();
}

const part = (feature: string, start: number, end: number, attrs: string, strand = "+", seq = "ctg-1") =>
  [seq, "test", feature, start, end, ".", strand, feature === "CDS" ? "0" : ".", attrs].join("\t");
const tx = 'gene_id "G.1"; transcript_id "T.2";';

describe("GTF", () => {
  it("matches the Python GENCODE converter, including a reverse strand stop codon", () => {
    const { rows, warnings, format } = read(
      "##description: fixture",
      part("stop_codon", 3, 5, tx, "-"),
      part("exon", 20, 50, tx, "-"),
      part("transcript", 1, 50, tx + ' transcript_type "protein_coding"; tag "a"; tag "b";', "-"),
      part("CDS", 20, 39, tx, "-"),
      part("CDS", 6, 10, tx, "-"),
      part("exon", 1, 10, tx, "-"),
      part("gene", 1, 100, 'gene_id "G.1"; gene_type "protein_coding"; gene_name "G1";', "-"),
    );
    expect(format).toBe("GTF");
    expect(warnings).toEqual([]);
    expect(rows).toEqual([{
      chrom: "ctg-1", start: 0, end: 50, strand: "-", symbol: "G1", geneId: "G.1", transcript: "T.2",
      line: "ctg-1\t0\t50\t2\t39\t-\tG1\tT.2\tcoding\t0,19\t10,50\tGene ID:G.1 Gene Type:protein_coding Transcript Type:protein_coding",
    }]);
  });

  it("infers GTF transcripts from exons, deduplicates exons and reads escaped names", () => {
    const one = String.raw`gene_name "A; \"B\""; gene_biotype "lncRNA"; gene_id G1; transcript_id T1;`;
    const { rows, warnings } = read(
      part("exon", 18, 18, one), part("exon", 3, 6, one),
      part("exon", 3, 6, one), part("exon", 2, 2, tx, "."),
    );
    expect(warnings.join(" ")).toMatch(/Inferred bounds.*2/);
    expect(rows[0].line.split("\t").slice(0, 11)).toEqual([
      "ctg-1", "2", "18", "2", "2", "+", 'A; "B"', "T1", "nonCoding", "2,17", "6,18",
    ]);
    expect(rows[1]).toMatchObject({ geneId: "G.1", transcript: "T.2", symbol: "G.1", start: 1, end: 2, strand: "." });
  });
});

describe("GFF3", () => {
  it("resolves shared exons through prefixed feature IDs, retaining explicit stable IDs", () => {
    const { rows, warnings, format } = read(
      "\uFEFF##gff-version 3\r",
      part("exon", 1, 10, "ID=E;Parent=transcript:A,transcript:B"),
      part("exon", 20, 30, "Parent=transcript:A"),
      part("CDS", 3, 8, "Parent=transcript:A"),
      part("mRNA", 1, 30, "ID=transcript:A;Name=Symbol-1;Parent=gene:G;transcript_id=A.2"),
      part("transcript", 1, 10, "ID=transcript:B;Name=Symbol-2;Parent=gene:G;transcript_id=B"),
      part("gene", 1, 31, "ID=gene:G;Name=A%20B%2CC%3B%3D%25;gene_id=G;biotype=protein_coding"),
      "###", "##FASTA", ">ctg-1", "ACGT",
    );
    expect(format).toBe("GFF3");
    expect(warnings).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ symbol: "A B,C;=%", transcript: "A.2", geneId: "G" });
    expect(rows[1]).toMatchObject({ symbol: "A B,C;=%", transcript: "B", geneId: "G" });
    expect(rows[0].line.split("\t").slice(3, 5)).toEqual(["2", "8"]);
    expect(rows[1].line.split("\t").slice(3, 5)).toEqual(["0", "0"]);
  });

  it("only ignores TAIR derived protein parents when their CDS is already on the transcript", () => {
    const plant = [
      part("gene", 1, 15, "ID=G"),
      part("mRNA", 1, 15, "ID=G.1;Parent=G"),
      part("exon", 1, 15, "Parent=G.1"),
      part("CDS", 5, 14, "Parent=G.1,G.1-Protein"),
      part("protein", 5, 14, "ID=G.1-Protein;Derives_from=G.1"),
    ];
    const { rows } = read(...plant,
      part("pseudogene", 21, 30, "ID=P"),
      part("pseudogenic_transcript", 21, 30, "Parent=P;ID=P.1"),
      part("pseudogenic_exon", 21, 30, "Parent=P.1"),
      part("transposable_element_gene", 31, 40, "ID=E"),
      part("mRNA_TE_gene", 31, 40, "Parent=E;ID=E.1"),
      part("exon", 31, 40, "Parent=E.1"),
    );
    expect(rows.map(r => r.transcript)).toEqual(["G.1", "P.1", "E.1"]);
    expect(rows[0].line.split("\t").slice(3, 5)).toEqual(["4", "14"]);
    expect(rows[1].line.split("\t")[8]).toBe("pseudo");
    expect(() => read(...plant, part("CDS", 1, 2, "Parent=G.1-Protein"))).toThrow(/No GFF3 transcript/);
  });

  it("uses NCBI accessions and reports genes with no models", () => {
    const { rows, warnings } = read(
      part("gene", 1, 80, "ID=gene-sample;gene=sample;gene_biotype=lncRNA"),
      part("lnc_RNA", 1, 20, "ID=rna-XR_123.4;Parent=gene-sample;transcript_id=XR_123.4"),
      part("exon", 1, 20, "Parent=rna-XR_123.4"),
      part("gene", 44, 80, "ID=gene-unused"),
    );
    expect(rows[0]).toMatchObject({ symbol: "sample", geneId: "gene-sample", transcript: "XR_123.4" });
    expect(warnings.join(" ")).toMatch(/Skipped 1/);
  });
});

describe("invalid input", () => {
  const exon = part("exon", 1, 10, tx);
  it.each([
    ["too few fields", /nine tab/],
    [part("exon", 0, 1, tx), /coordinates/],
    [part("exon", 3, 2, tx), /coordinates/],
    [part("exon", 1.2, 6, tx), /coordinates/],
    [part("exon", 2, 4, tx, "x"), /strand/],
    [part("exon", 1, 2, tx, "+", "__proto__"), /sequence name/],
    [part("gene", 1, 2, "ID=G;Name=bad%09name"), /Control character/],
    [part("exon", 2, 4, tx + ' transcript_id "T3";'), /Conflicting/],
    [part("exon", 2, 4, tx + ' gene_type "incomplete;'), /attributes/],
    [part("exon", 2, 4, 'gene_id "G1";'), /transcript_id/],
    [part("exon", 2, 4, 'transcript_id "T1";'), /gene ID/],
    [part("exon", 2, 4, "Parent=bad%2Cname"), /Parent ID/],
    [part("exon", 2, 4, "Parent=missing"), /No GFF3 transcript/],
    [part("exon", 2, 4, "Parent=bad%0Aid"), /Parent ID/],
    [part("mRNA", 1, 10, "ID=T1;Parent=G1,G2"), /multiple gene parents/],
    [part("mRNA", 1, 10, "ID=T1;Parent=G1"), /Missing parent gene/],
    [part("transcript", 2, 4, tx), /exon records/],
    [part("CDS", 1, 3, tx), /exon records/],
  ])("includes input line number for %s", (bad, message) => {
    const load = () => read("# test", "", bad);
    expect(load).toThrow(/^Line 3:/);
    expect(load).toThrow(message);
  });

  it("rejects conflicting transcript data and intervals that refBed cannot represent", () => {
    expect(() => read("##gff-version 3", exon)).toThrow(/Line 2:.*one annotation format/);
    expect(() => read(exon, part("exon", 10, 20, tx))).toThrow(/Line 2:.*Overlapping/);
    expect(() => read(exon, part("exon", 11, 20, tx, "-"))).toThrow(/Line 2:.*strand/);
    expect(() => read(exon, part("exon", 11, 20, tx.replace("G.1", "G2")))).toThrow(/Conflicting gene/);
    expect(() => read(exon, part("transcript", 2, 10, tx))).toThrow(/outside transcript/);
    expect(() => read(exon, part("CDS", 4, 13, tx))).toThrow(/outside an exon/);
    expect(() => read(exon, part("CDS", 1, 4, tx), part("CDS", 6, 8, tx))).toThrow(/Gap in the coding/);
    expect(() => read(exon, part("gene", 1, 9, 'gene_id "G.1"'))).toThrow(/does not fit gene/);
    expect(() => read("# empty")).toThrow(/No transcripts/);
  });
});
