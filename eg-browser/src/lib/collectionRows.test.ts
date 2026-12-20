import { describe, expect, it } from "vitest";
import { parse4dn, parseEncode } from "./collectionRows";

const header = "url\tProject\tAssembly\tType\tBiosource\tAssay\tReplicate\tDataset\tDescription\tLab\tPublications\tAccession\tExperiment\tname\tcolor\taltColor";
const url = "https://4dn-open-data-public.s3.amazonaws.com/fourfront-webprod/wfoutput/a844f39f-3aa7-4e21-ba09-7683e1d91ab2/4DNFIH1NZ1M8.hic";
const data = [
  url, "4DN", "GRCh38", "contact matrix", '"wannabe" Treg', "MboI", "merged replicates",
  "Hi-C on Treg", "", "Jesse Dixon, SALK", "", "4DNFIH1NZ1M8", "DNESW7WYVHO", "", "", "",
];
const tsv = (row: string[]) => "\ufeff" + header + "\r\n" + row.join("\t") + "\r\n";

describe("IGV 4DN TSV", () => {
  it("preserves literal quotes and empty fields and restores the truncated experiment accession", () => {
    expect(parse4dn(tsv(data), "GRCh38")).toEqual([{
      url, type: "hic", output: "contact matrix", target: "", sample: '"wannabe" Treg',
      assay: "MboI", replicate: "merged replicates", dataset: "Hi-C on Treg",
      lab: "Jesse Dixon, SALK", accession: "4DNFIH1NZ1M8", experiment: "4DNESW7WYVHO",
    }]);
  });

  it.each([
    ["boundaries", ".bed.gz", "bed"],
    ["compartments", ".bw", "bigwig"],
    ["insulation score-diamond", ".bw", "bigwig"],
  ])("checks the extension for %s", (output, extension, type) => {
    const row = [...data];
    row[3] = output;
    row[12] = "4DNESW7WYVHO";
    expect(() => parse4dn(tsv(row), "GRCh38")).toThrow();
    row[0] = url.replace(".hic", extension);
    expect(parse4dn(tsv(row), "GRCh38")[0]).toMatchObject({
      url: row[0], output, type, experiment: row[12],
    });
  });

  it("rejects wrong assemblies, incomplete records, duplicate files and unsafe paths", () => {
    const text = tsv(data);
    for (const broken of [
      "", header + "\n", text.replace("Assembly", "Something"), text.replace("GRCh38", "GRCm38"),
      tsv(data.slice(0, -1)), text + data.join("\t"), text.replace("DNESW7WYVHO", "DNES"),
      text.replace("https:", "http:"), text.replace(".com/", ".com.example/"),
      text.replace("a844f39f", "malformed"), text.replace("4DNFIH1NZ1M8.hic", "4DNFIH1NZ1M9.hic"),
      text.replace(".hic", ".hic?key=abc"),
    ]) expect(() => parse4dn(broken, "GRCh38")).toThrow(/4DN/);
  });
});

const path = "2020/07/23/d37ff369-d331-400c-9e2a-200841f1bb2c";
const chip = [
  "ENCFF168NAA", "skin", "ChIP-seq", " H3K27ac ", "1", "1_1", "signal p-value",
  "bigWig", "Bradley Bernstein, Broad", "ENCSR214UZE", path,
];
const encode = (rows: unknown[], category = "chip") => JSON.stringify({ genome: "hg38", category, rows });

describe("ENCODE catalogs", () => {
  it("normalizes labels and builds the public URL from validated components", () => {
    expect(parseEncode(encode([chip]), "hg38", "chip")).toEqual([{
      accession: "ENCFF168NAA", sample: "skin", assay: "ChIP-seq", target: "H3K27ac",
      replicate: "Bio 1 · Tech 1_1", output: "signal p-value", type: "bigwig",
      lab: "Bradley Bernstein, Broad", experiment: "ENCSR214UZE", dataset: "",
      url: "https://encode-public.s3.amazonaws.com/" + path + "/ENCFF168NAA.bigWig",
    }]);
  });

  it.each([["signals", "bigWig", "bigwig"], ["hic", "hic", "hic"], ["other", "bigBed", "bigbed"]])(
    "matches %s format and keeps empty optional fields", (category, format, type) => {
      const row = ["ENCFF168NAA", "", "HiC", "", "", "", "contact matrix", format, "", "", path];
      expect(parseEncode(encode([row], category), "hg38", category)[0]).toMatchObject({
        type, sample: "", replicate: "", experiment: "", url: expect.stringMatching(format + "$"),
      });
    },
  );

  it("rejects mismatched categories, assemblies, invalid fields and ambiguous accessions", () => {
    for (const broken of [
      "", "null", encode([]), encode([chip], "other"), encode([chip]).replace("hg38", "hg19"),
      encode([chip, chip]), encode([chip.slice(1)]), encode([chip, null]), encode([[...chip, "extra"]]),
      ...[[0, "ENCFF168NAA?x"], [1, null], [3, "bad\nlabel"], [7, "bigBed"], [9, "ENCFF168NAA"],
        [10, "https://other.example/" + path], [10, path + "/"], [10, path.replace("07", "13")],
        [10, path.replace("d37ff369", "bad-uuid")]].map(([key, value]) => {
          const row: unknown[] = [...chip];
          row[Number(key)] = value;
          return encode([row]);
        }),
    ]) expect(() => parseEncode(broken, "hg38", "chip")).toThrow(/ENCODE/);
  });
});
