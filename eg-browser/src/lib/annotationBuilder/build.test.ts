import { readFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { buildAnnotation } from "./build";
import { exampleAnnotation } from "./example";

const chromosomes = [{ name: "chr1", length: 100000 }];
const example = exampleAnnotation(chromosomes)!;
const build = (file: File, assembly = chromosomes) =>
  buildAnnotation({ file, chromosomes: assembly }, () => {});

it("packages the same track and indexes used in the example preview", async () => {
  const result = await build(example);
  expect(result).toMatchObject({ format: "GTF", transcripts: 2, sequences: 1, loci: 1, issue: "", warnings: [] });
  const entries = unzipSync(new Uint8Array(await result.archive.arrayBuffer()));
  expect(Object.keys(entries)).toEqual(result.files.map(f => f.name));
  for (const file of result.files) expect(entries[file.name]).toEqual(new Uint8Array(await file.arrayBuffer()));
  const [data, , names] = Object.values(entries);
  expect(gunzipSync(data).toString().split("\n")).toContain(result.preview.line);
  expect(gunzipSync(names).toString()).toBe("DEMO1\tchr1\t10000\t85000\t+\tDEMO_G1\tDEMO_T1,DEMO_T2\n");
});

it("detects gzip, handles CRLF and an unterminated line, and keeps original GFF3 names", async () => {
  const lines = [
    "##gff-version 3",
    "1\t.\tgene\t1\t90\t.\t-\t.\tID=G;Name=A",
    "1\t.\tmRNA\t1\t90\t.\t-\t.\tID=T;Parent=G",
    "1\t.\texon\t1\t90\t.\t-\t.\tParent=T",
  ];
  const bytes = gzipSync(lines.join("\r\n"));
  const result = await build(new File([bytes], "../test.gff3.gz"));
  expect(result.archive.name).toBe("test.refbed.zip");
  expect(result).toMatchObject({
    format: "GFF3", issue: "", previewChrom: "chr1", preview: { chrom: "1", start: 0, end: 90, strand: "-", symbol: "A" },
  });
  await expect(build(new File([bytes.subarray(0, -5)], "partial.gz"))).rejects.toThrow(/complete UTF-8/);
});

it("distinguishes partial matches from a mismatched, too short or ambiguous assembly", async () => {
  const other = { name: "chrZ", length: 100 };
  expect((await build(example, [other])).issue).toMatch(/No sequence names/);
  expect((await build(example, [{ ...other, name: "chr1" }])).issue).toMatch(/past the end/);
  const extra = (chrom: string) => new File([example,
    chrom + '\t.\texon\t2\t10\t.\t+\t.\tgene_id "G"; transcript_id "T";'], "two.gtf");
  const partial = await build(extra("chrZ"));
  expect(partial.issue).toBe("");
  expect(partial.warnings[0]).toContain("1 unmatched sequence (chrZ)");
  expect(partial.transcripts).toEqual(3);
  expect((await build(extra("1"))).issue).toContain("Multiple sequence names");
});

it("builds identical annotations from both guide downloads and the built-in example", async () => {
  const result = await build(example);
  for (const name of ["example-genes.gtf", "example-genes.gff3"]) {
    const input = readFileSync(new URL("../../../../docs/static/downloads/local/" + name, import.meta.url));
    const converted = await build(new File([input], name));
    for (const [i, file] of converted.files.entries()) {
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(await result.files[i].arrayBuffer()));
    }
  }
});

it("builds the same two searchable isoforms from both annotations paired with example.fa", async () => {
  const sequences = [{ name: "ctgA", length: 120 }, { name: "ctgB", length: 80 }];
  const download = (name: string) => readFileSync(new URL("../../../../docs/static/downloads/local/" + name, import.meta.url));
  const annotations = await Promise.all(["example.gtf", "example.gff3"].map(name =>
    build(new File([download(name)], name), sequences)));
  for (const annotation of annotations) {
    expect(annotation).toMatchObject({
      transcripts: 2, loci: 1, warnings: [], issue: "", previewChrom: "ctgA",
      preview: { symbol: "DEMO1", start: 10, end: 85 },
    });
    expect(gunzipSync(await annotation.files[2].arrayBuffer()).toString())
      .toBe("DEMO1\tctgA\t10\t85\t+\tDEMO_G1\tDEMO_T1,DEMO_T2\n");
  }
  for (const [i, file] of annotations[0].files.entries()) {
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(await annotations[1].files[i].arrayBuffer()));
  }
});
