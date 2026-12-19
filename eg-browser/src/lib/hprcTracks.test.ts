import { expect, it } from "vitest";
import { parseHprcTracks } from "./hprcTracks";

const sample = "HG00438";
const header = "sample_id\tdata_type\tsize_bytes\tdata_attributes\tbrowser_attributes";
const base = "https://hprc-epigenome.s3.us-east-2.amazonaws.com/samples/" + sample + "/";
const manifest = (...rows: string[]) => [header, ...rows].join("\r\n");

function row(assay: string, type: string, coordinate: string, file: string, extra: object = {}) {
  return [sample, assay, 123, "{}", JSON.stringify({
    type, coordinate, url: base + file,
    ...(coordinate.startsWith(sample) && { metadata: { genome: coordinate } }),
    ...extra,
  })].join("\t");
}

function alignment(hap: number, ref = "hg38") {
  return row("assembly", "genomealign", ref, `hap${hap}_vs_${ref}.gz`, { querygenome: `${sample}_${hap}` });
}

const one = sample + "_1";
const two = sample + "_2";
const gene = row("annotation", "refbed", one, "hap1.refbed.gz");

it("selects one reference and groups each haplotype with its own alignment in order", () => {
  const text = manifest(
    alignment(2), alignment(2, "chm13"), alignment(1, "chm13"), alignment(1),
    row("chromatin_conformation", "hic", "hg38", "hg38.hic"),
    row("chromatin_conformation", "hic", "chm13", "chm13.hic"),
    row("annotation", "refbed", two, "hap2.refbed.gz"), gene,
  );
  for (const reference of ["hg38", "t2t-chm13-v2.0"] as const) {
    const tracks = parseHprcTracks(text, sample, reference);
    expect(tracks.map(({ layer, track }) => [layer, track.genome, track.metadata.genome, track.querygenome])).toEqual([
      ["hic", reference, reference, undefined],
      ["alignment", reference, reference, one],
      ["genes", one, one, undefined],
      ["alignment", reference, reference, two],
      ["genes", two, two, undefined],
    ]);
    expect(tracks[0].track.url).toBe(base + (reference === "hg38" ? "hg38.hic" : "chm13.hic"));
  }
});

it("keeps only supported assays and builds display properties locally", () => {
  const text = manifest(
    alignment(1), alignment(2),
    row("expression", "bigwig", "hg38", "expression.plus.hg38.bw", {
      options: { color: "bad" }, name: "bad", indexUrl: "https://outside.example/", tracks: [{}],
    }),
    row("expression", "bigwig", one, "expression.minus.hap1.specific.bw"),
    row("expression", "bigwig", one, "expression.minus.hap1.combined.bw"),
    row("methylation", "modbed", one, "methylation.ONT.hap1.modbed.gz"),
    row("methylation", "methylc", two, "methylation.PacBio.hap2.methylc.gz"),
    row("chromatin_conformation", "hic", one, "ind_specific.hic"),
    row("chromatin_accessibility", "bigwig", two, "fiberseq.ONT.all.percent.accessible.bw"),
    row("chromatin_accessibility", "bigwig", two, "fiberseq.PacBio.all.percent.accessible.bw"),
    row("chromatin_accessibility", "bigwig", two, "fiberseq.ONT.all.fire.coverage.bw"),
    gene.replace(".s3.us-east-2.", ".s3."),
  );
  const tracks = parseHprcTracks(text, sample, "hg38");
  expect(tracks.map(t => t.layer)).toEqual([
    "expression", "alignment", "genes", "methylation-ont", "expression",
    "alignment", "methylation-pacbio", "accessibility", "accessibility",
  ]);
  expect(JSON.stringify(tracks)).not.toMatch(/bad|outside|combined|ind_specific|fire.coverage|"tracks"/);
  expect(new Set(tracks.map(t => t.track.id)).size).toBe(tracks.length);
});

it("omits missing files or indexes and still requires both published alignments", () => {
  const text = manifest(alignment(1), alignment(2), gene);
  const prefix = "samples/" + sample + "/";
  const files = new Set([1, 2].flatMap(hap => ["", ".tbi"].map(suffix =>
    prefix + "hap" + hap + "_vs_hg38.gz" + suffix)));
  const layers = () => parseHprcTracks(text, sample, "hg38", files).map(t => t.layer);
  expect(layers()).toEqual(["alignment", "alignment"]);
  files.add(prefix + "hap1.refbed.gz");
  expect(layers()).toEqual(["alignment", "alignment"]);
  files.add(prefix + "hap1.refbed.gz.tbi");
  expect(layers()).toEqual(["alignment", "genes", "alignment"]);
  files.delete(prefix + "hap2_vs_hg38.gz.tbi");
  expect(layers).toThrow(/alignments/);
});

it("does not use an incomplete, ambiguous or mismatched alignment pair", () => {
  for (const invalid of [
    alignment(2, "chm13"), alignment(1), alignment(2).replace(two, one),
    alignment(2).replace("hap2_vs", "hap1_vs"), alignment(2).replace(sample + "\t", "HG00439\t"),
    alignment(2).replace("us-east-2.amazonaws.com", "us-east-2.amazonaws.com.example.org"),
    alignment(2).replace("/samples/", "/samples/other/../"), alignment(2).replace("https:", "http:"),
    alignment(2).replace(base, base.replace(sample, "HG00439")),
  ]) {
    expect(() => parseHprcTracks(manifest(alignment(1), invalid), sample, "hg38")).toThrow(/alignments/);
  }
  expect(() => parseHprcTracks(manifest(alignment(1), alignment(2), alignment(1)), sample, "hg38")).toThrow(/alignments/);
});

it("ignores malformed or conflicting optional rows without forwarding unsafe fields", () => {
  const text = manifest(
    alignment(1), alignment(2), sample + "\tannotation\t1\t{}\t{",
    row("annotation", "refbed", one, "hap1.refbed.gz", { metadata: { genome: two } }),
    row("annotation", "refbed", two, "hap1.refbed.gz"), gene.replace(".gz", ".gz?key=private"),
    gene.replace("refbed", "bigwig"), gene.replace("annotation", "expression"),
  );
  expect(parseHprcTracks(text, sample, "hg38").map(t => t.layer)).toEqual(["alignment", "alignment"]);
  expect(() => parseHprcTracks(text, "../" + sample, "hg38")).toThrow(/Invalid/);
  expect(() => parseHprcTracks("<html>", sample, "hg38")).toThrow(/format/);
});
