import { describe, expect, it, vi } from "vitest";
import GenomeSerializer from "wuepgg3-track/src/genome-hub/GenomeSerializer";
import DisplayedRegionModel from "wuepgg3-track/src/models/DisplayedRegionModel";
import { createIndexedFasta } from "./localFasta";
import { fileBytes, type Chromosomes } from "./fastaBytes";

function createLocalFasta(fasta: File, index: string, chromosomes: Chromosomes) {
  return createIndexedFasta(fileBytes(fasta), index, chromosomes);
}

const file = (text: string) => new File([text], "assembly.fa");
const chr = (name: string, length: number) => ({ name, length });
function region(chromosomes: ReturnType<typeof chr>[], start = 0, end?: number) {
  const { navContext } = GenomeSerializer.deserialize({ id: "example", name: "example", chromosomes });
  return new DisplayedRegionModel(navContext, start, end).getGenomeIntervals();
}

describe("local indexed FASTA", () => {
  it.each(["\n", "\r\n"])("reads every interval across %j wraps, including a short last line", async eol => {
    const header = ">  #scaffold α description" + eol;
    const lines = ["gCtt", "NYrW", "Sb"];
    const sequence = lines.join("");
    const chromosomes = [chr("#scaffold", sequence.length)];
    const index = ["#scaffold", sequence.length, new Blob([header]).size, 4, 4 + eol.length].join("\t");
    const source = await createLocalFasta(file(header + lines.join(eol) + eol), index, chromosomes);
    for (let start = 0; start < sequence.length; start++) {
      for (let end = start + 1; end <= sequence.length; end++) {
        const [record] = await source.getData(region(chromosomes, start, end));
        expect(record).toBe(sequence.slice(start, end));
      }
    }
  });

  it("matches by name, supports different line widths and reads both sides of a contig boundary", async () => {
    const chromosomes = [chr("b", 3), chr("a", 6)];
    const fasta = file(">a\nACG\nTGC\n>b\nNat");
    const source = await createLocalFasta(fasta, "b 3 14 3 3\na 6 3 3 4", chromosomes);
    const records = await source.getData(region(chromosomes, 1, 7));
    expect(records).toEqual(["at", "ACGT"]);
  });

  it("handles a large unwrapped record without reading it into memory or truncating the offset", async () => {
    const length = 2 ** 32 + 16;
    const chromosomes = [chr("a", length)];
    const fasta = file(">a\n");
    Object.defineProperty(fasta, "size", { value: length + 3 });
    const slice = vi.spyOn(fasta, "slice").mockImplementation((start = 0, end = length + 3) => {
      expect(end - start).toBeLessThanOrEqual(8);
      if (start === 0) return new Blob([">a\n".slice(0, end)]);
      return new Blob(["a".repeat(Math.min(end, length + 3) - start)]);
    });
    const source = await createLocalFasta(fasta, "a " + length + " 3 " + length + " " + length, chromosomes);
    slice.mockClear();
    const [record] = await source.getData(region(chromosomes, length - 5, length));
    expect(record).toBe("aaaaa");
    expect(slice.mock.calls).toEqual([[length - 2, length + 3]]);
    await expect(source.getData(region(chromosomes))).rejects.toThrow(/zoom in/i);
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it("bounds startup reads and checks other headers on first use", async () => {
    const names = Array.from({ length: 1000 }, (_, i) => "s" + String(i).padStart(3, "0"));
    const fasta = file(names.map(name => ">" + name + "\nA\n").join("").replace(">s321", ">x321"));
    const slice = vi.spyOn(fasta, "slice");
    const chromosomes = names.map(name => chr(name, 1));
    const index = names.map((name, i) => name + " 1 " + (8 * i + 6) + " 1 2").join("\n");
    const source = await createLocalFasta(fasta, index, chromosomes);
    expect(slice.mock.calls.length).toBeLessThan(30);
    await expect(source.getData(region(chromosomes, 321, 322))).rejects.toThrow(/s321/);

    // First access to an unsampled chromosome failed. A transient read
    // error must not poison all later requests for that chromosome.
    const flaky = fileBytes(fasta);
    const request = vi.spyOn(flaky, "read");
    const retry = await createIndexedFasta(flaky, index, chromosomes);
    request.mockRejectedValueOnce(new Error("timeout"));
    const target = region(chromosomes, 322, 323);
    await expect(retry.getData(target)).rejects.toThrow(/timeout/);
    await expect(retry.getData(target)).resolves.toEqual(["A"]);
  });
});

describe("local FASTA validation", () => {
  const chromosomes = [chr("a", 8)];
  const fasta = file(">a\nACGT\nacgt\n");
  const index = "a 8 3 4 5";

  it("requires a FASTA index and uncompressed sequence", async () => {
    await expect(createLocalFasta(fasta, "a 8", chromosomes)).rejects.toThrow(/five-column/);
    const compressed = new File([new Uint8Array([31, 139, 8])], "assembly.fa");
    await expect(createLocalFasta(compressed, index, chromosomes)).rejects.toThrow(/uncompressed/);
  });

  it("rejects missing, extra, duplicate and renamed sequences and different sizes", async () => {
    for (const entries of [[], [chr("A", 8)], [chr("a", 9)], [...chromosomes, chr("b", 1)]]) {
      await expect(createLocalFasta(fasta, index, entries)).rejects.toThrow(/assembly/);
    }
    await expect(createLocalFasta(fasta, index + "\na 8 30 8 9", chromosomes)).rejects.toThrow(/Duplicate/);
    await expect(createLocalFasta(fasta, index + "\nb 8 30 8 9", [...chromosomes, ...chromosomes]))
      .rejects.toThrow(/assembly/);
  });

  it.each(["0 4 5", "4 4 5", "3 4 4", "3 4 7", "3 9 10", "3 5 6", "9007199254740991 4 5"])(
    "rejects incompatible or unsafe offsets and wrapping in %s",
    async layout => {
      await expect(createLocalFasta(fasta, "a 8 " + layout, chromosomes)).rejects.toThrow(/index/);
    },
  );

  it.each([">b\nACGT\nacgt\n", ">a\nACGT\nacg", ">a\nACGT\nacgtNN", ">a\nACGT\nacgt\n>b\nA"])(
    "rejects a wrong header, truncation or unindexed content in %j",
    async content => {
      await expect(createLocalFasta(file(content), index, chromosomes)).rejects.toThrow(/index/);
    },
  );

  it("rejects malformed bases or line breaks inside a requested range", async () => {
    for (const content of [">a\nACGT\nACG\nTACGT", ">a\nACGT\nAC>T\nACGT"]) {
      const source = await createLocalFasta(file(content), "a 12 3 4 5", [chr("a", 12)]);
      await expect(source.getData(region([chr("a", 12)]))).rejects.toThrow(/index/);
    }
  });

  it("never silently clips an out-of-range or missing interval", async () => {
    const source = await createLocalFasta(fasta, index, chromosomes);
    await expect(source.getData(region([chr("b", 1)]))).rejects.toThrow(/outside/);
    await expect(source.getData(region([chr("a", 9)]))).rejects.toThrow(/outside/);
  });
});
