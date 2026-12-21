import { gunzipSync, gzipSync } from "fflate";
import { expect, it } from "vitest";
import { buildAnnotation } from "../annotationBuilder/build";
import { exampleAnnotation } from "../annotationBuilder/example";
import { validateGene } from "./validateGene";

const chromosomes = [{ name: "chr1", length: 100_000 }];
async function fixture(name = "chr1", extra = "") {
  const gtf = exampleAnnotation([{ ...chromosomes[0], name }])!;
  const file = new File([gtf, extra], "genes.gtf");
  return (await buildAnnotation({ file, chromosomes }, () => {})).files;
}

it("reopens a local annotation with aliases and additional unmatched contigs", async () => {
  const files = await fixture("1", 'chrZ\t.\texon\t2\t10\t.\t+\t.\tgene_id "G"; transcript_id "T";');
  await expect(validateGene(files, chromosomes)).resolves.toBeUndefined();
});

it("accepts a multiblock TBI and looks up genes at both ends of the index", async () => {
  const files = await fixture("chr1", 'chr1\t.\texon\t140000000\t140000100\t.\t+\t.\tgene_id "Z"; transcript_id "T";');
  await expect(validateGene(files, [{ name: "chr1", length: 150_000_000 }])).resolves.toBeUndefined();
  await expect(validateGene(files, chromosomes)).rejects.toThrow(/past the end/);
});

it("rejects unrelated assemblies and conflicting sequence aliases", async () => {
  await expect(validateGene(await fixture("chr2"), chromosomes)).rejects.toThrow(/match this assembly/);
  const files = await fixture("1", 'chr1\t.\texon\t2\t10\t.\t+\t.\tgene_id "G"; transcript_id "T";');
  await expect(validateGene(files, chromosomes)).rejects.toThrow(/Multiple sequence names/);
});

it.each([0, 1, 2])("rejects a damaged component at position %s despite its filename", async i => {
  const files = await fixture();
  files[i] = new File([files[i].slice(0, 28)], files[i].name);
  await expect(validateGene(files, chromosomes)).rejects.toThrow(/refBed/);
});

it("rejects a malformed TSV and a valid-looking index for different transcripts", async () => {
  const [data, index, names] = await fixture();
  const replace = (line: string) => new File([gzipSync(new TextEncoder().encode(line))], names.name);
  await expect(validateGene([data, index, replace("DEMO1\tchr1\n")], chromosomes)).rejects.toThrow(/search index/);
  const swapped = replace("DEMO1\tchr1\t10000\t85000\t+\tDEMO_G1\tOTHER\n");
  await expect(validateGene([data, index, swapped], chromosomes)).rejects.toThrow(/do not match/);
});

it("requires the TBI and search index to use the same native chromosome names", async () => {
  const [data, , names] = await fixture();
  const [, other] = await fixture("1");
  await expect(validateGene([data, other, names], chromosomes)).rejects.toThrow(/do not match/);
});

it("rejects a name entry whose bounds do not match the indexed transcripts", async () => {
  const [data, index, names] = await fixture();
  const shifted = new File(["DEMO1\tchr1\t9999\t85000\t+\tDEMO_G1\tDEMO_T1,DEMO_T2\n"], names.name);
  await expect(validateGene([data, index, shifted], chromosomes)).rejects.toThrow(/do not match/);
});

it("rejects ordinary gzip data even when it contains the expected refBed records", async () => {
  const [data, index, names] = await fixture();
  const bytes = new Uint8Array(await data.arrayBuffer());
  const gzip = gzipSync(gunzipSync(bytes.subarray(0, bytes.length - 28)));
  await expect(validateGene([new File([gzip], data.name), index, names], chromosomes)).rejects.toThrow(/do not match/);
});
