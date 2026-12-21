import { describe, expect, it, vi } from "vitest";
import { parseAssemblyText } from "../components/genome-hub/assemblyBuilder";
import { buildFastaIndex } from "./buildFastaIndex";
import { fileBytes, MAX_HEADER } from "./fastaBytes";
import { createIndexedFasta } from "./localFasta";

const file = (text: string) => new File([text], "example.fa");
const chunk = 4 * 1024 * 1024;

describe("building a local FASTA index", () => {
  it("counts bytes in descriptions, keeps the first identifier and supports different wraps per sequence", async () => {
    const header = "\n>  #ctgA α description\r\n";
    const body = "AcgT\r\nnNyR\r\nU\r\n";
    const next = "\n>ctgB\tanother\n";
    const fasta = file(header + body + next + "ac-\nN.x");
    const index = await buildFastaIndex(fasta);
    expect(index).toBe([
      ["#ctgA", 9, file(header).size, 4, 6].join("\t"),
      ["ctgB", 6, file(header + body + next).size, 3, 4].join("\t"),
      "",
    ].join("\n"));
    const reader = await createIndexedFasta(fileBytes(fasta), index, parseAssemblyText(index).chromosomes);
    expect(await reader.getData([
      { chr: "#ctgA", start: 2, end: 9 },
      { chr: "ctgB", start: 0, end: 6 },
    ])).toEqual(["gTnNyRU", "ac-N.x"]);
  });

  it("uses the samtools line width on a single unterminated line", async () => {
    expect(await buildFastaIndex(file(">a\nACT"))).toBe("a\t3\t3\t3\t4\n");
  });

  it("scans in bounded slices and handles CR and LF in different chunks", async () => {
    const length = chunk - 5;
    const fasta = file(">a\r\n" + "A".repeat(length) + "\r\nTG\r\n");
    const slice = vi.spyOn(fasta, "slice");
    const progress: number[] = [];
    const index = await buildFastaIndex(fasta, bytes => progress.push(bytes));
    expect(slice.mock.calls).toEqual([[0, chunk], [chunk, fasta.size]]);
    expect(progress).toEqual([chunk, fasta.size]);
    expect(index).toBe(["a", length + 2, 4, length, length + 2].join("\t") + "\n");
    const reader = await createIndexedFasta(fileBytes(fasta), index, [{ name: "a", length: length + 2 }]);
    expect(await reader.getData([{ chr: "a", start: length - 1, end: length + 2 }])).toEqual(["ATG"]);
  });

  it("handles a long unwrapped sequence and a header split across chunks", async () => {
    const length = chunk * 2 - 5;
    const fasta = file(">a\n" + "A".repeat(length) + "\n>b\nC\n");
    const index = await buildFastaIndex(fasta);
    expect(index).toBe(["a", length, 3, length, length + 1].join("\t") + "\n" +
      ["b", 1, chunk * 2 + 2, 1, 2].join("\t") + "\n");
  });

  it.each([
    ["", /no sequences/],
    ["ATG\n", /header/],
    [">a\n>b\nA", /no sequence/],
    [">a\nA\n>a duplicate\nT", /Duplicate a/],
    ["> \nA", /sequence name/],
    [">constructor\nA", /reserved/],
    [">a:b\nA", /sequence name/],
    [">a\nAA\nC\nT", /line 4:.*line lengths/],
    [">a\nA\nTT", /line lengths/],
    [">a\nAA\nGG\r\n", /consistent line endings/],
    [">a\nAA\rC", /LF or CRLF/],
    [">a\nAA\r", /LF or CRLF/],
    [">a\nA\n\nA", /blank lines/],
    [">a\nAC A", /nucleotide/],
    [">a\nAT3", /nucleotide/],
  ] as const)("rejects malformed FASTA %j", async (text, message) => {
    await expect(buildFastaIndex(file(text))).rejects.toThrow(message);
  });

  it("rejects oversized headers, invalid UTF-8 and compressed inputs without producing an index", async () => {
    await expect(buildFastaIndex(file(">a " + "x".repeat(MAX_HEADER) + "\nA"))).rejects.toThrow(/64 KiB/);
    await expect(buildFastaIndex(new File([">", new Uint8Array([255]), "\nA"], "x.fa"))).rejects.toThrow(/UTF-8/);
    await expect(buildFastaIndex(new File([new Uint8Array([31, 139])], "x.fa.gz"))).rejects.toThrow(/BGZF/);
  });
});
