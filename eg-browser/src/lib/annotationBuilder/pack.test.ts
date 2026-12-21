import { gunzipSync } from "node:zlib";
import { TabixIndexedFile } from "@gmod/tabix";
import type { GenericFilehandle } from "generic-filehandle";
import { expect, it } from "vitest";
import { NameIndex } from "wuepgg3-track/src/geneSearch/names";
import { pack } from "./pack";
import type { AnnotationRow } from "./parse";

function row(chrom: string, start: number, end: number, transcript: string, geneId = "g1", strand = "+"): AnnotationRow {
  const symbol = "Test";
  const line = [chrom, start, end, start, end, strand, symbol, transcript, "coding", start, end, "Gene ID:" + geneId].join("\t");
  return { chrom, start, end, transcript, symbol, geneId, strand, line };
}

// Exercise the same reader used by EG3 with in-memory byte ranges.
function reader(files: ReturnType<typeof pack>) {
  function handle(bytes: Uint8Array) {
    const data = Buffer.from(bytes);
    return {
      async read(buffer: Buffer, offset: number, length: number, position: number) {
        return { bytesRead: data.copy(buffer, offset, position, position + length), buffer };
      },
      async readFile() { return data; },
    } as GenericFilehandle;
  }
  const file = new TabixIndexedFile({ filehandle: handle(files.data), tbiFilehandle: handle(files.tabix) });
  return {
    file,
    async lines(chrom: string, start: number, end: number) {
      const result: string[] = [];
      await file.getLines(chrom, start, end, line => result.push(line));
      return result;
    },
  };
}

it("preserves half-open overlaps, split loci, strands, gene IDs and sorted transcript aliases", async () => {
  const a = row("chr1", 0, 100, "tx2");
  const b = row("chr1", 90, 120, "tx1.1");
  const c = row("chr1", 120, 130, "tx3");
  const d = row("chr1", 15, 50, "minus", "g1", "-");
  const e = row("chr1", 20, 60, "other", "g2");
  const f = row("chr2", 0, 10, "chr2Tx");
  const files = pack([f, c, b, a, e, d]);
  const { file, lines } = reader(files);
  expect(await file.getMetadata()).toMatchObject({
    coordinateType: "zero-based-half-open", refIdToName: ["chr1", "chr2"], columnNumbers: { ref: 1, start: 2, end: 3 },
  });
  expect(await file.lineCount("chr1")).toBe(5);
  expect(await lines("chr1", 99, 100)).toEqual([a.line, b.line]);
  expect(await lines("chr1", 100, 120)).toEqual([b.line]);
  expect(await lines("chr1", 120, 121)).toEqual([c.line]);
  expect(await lines("chr2", 0, 1)).toEqual([f.line]);
  const tsv = gunzipSync(files.names).toString();
  expect(files.loci).toBe(5);
  expect(tsv.split("\n")[0]).toBe("Test\tchr1\t0\t120\t+\tg1\ttx1.1,tx2");
  const index = new NameIndex(tsv);
  expect(index.search("test")).toHaveLength(5);
  expect(index.search("g2")).toMatchObject([{ start: 20, end: 60, strand: "+" }]);
  expect(index.search("TX1")).toMatchObject([{ start: 0, end: 120, matched: "tx1.1" }]);
  expect(index.search("minus")).toMatchObject([{ start: 15, end: 50, strand: "-" }]);
});

it("indexes multiblock transcripts, long intervals, sparse windows and multi-block TBI files", async () => {
  const a = row("contig-1", 1, 75_000_000, "wide");
  const exons = Array.from({ length: 12000 }, (_, i) => 1 + i * 6250);
  const fields = a.line.split("\t");
  fields[9] = exons.join(",");
  fields[10] = exons.map((x, i) => i === exons.length - 1 ? a.end : x + 120).join(",");
  a.line = fields.join("\t") + " β";
  const b = row("contig-1", 16384, 20000, "nested");
  const c = row("contig-1", 100_000_000, 100_000_500, "distant");
  const d = row("contig-2", 2 ** 29 - 500, 2 ** 29, "last");
  const files = pack([d, c, a, b]);
  expect(gunzipSync(files.data).toString()).toBe([a, b, c, d].map(r => r.line + "\n").join(""));
  expect(gunzipSync(files.tabix).length).toBeGreaterThan(65536);
  const { lines } = reader(files);
  expect(await lines(a.chrom, 16384, 16385)).toEqual([a.line, b.line]);
  expect(await lines(a.chrom, a.end - 1, a.end)).toEqual([a.line]);
  expect(await lines(a.chrom, a.end, c.start)).toEqual([]);
  expect(await lines(c.chrom, c.start, c.end)).toEqual([c.line]);
  expect(await lines(d.chrom, d.start, d.end)).toEqual([d.line]);
});

it("finds the last base of a transcript ending on a Tabix bin boundary", async () => {
  const rows = [14, 17, 20, 23, 26, 29].map((shift, i) =>
    row("chr1", 2 ** shift - 384, 2 ** shift, "edge" + i));
  const { lines } = reader(pack(rows));
  for (const r of rows) {
    expect(await lines(r.chrom, r.end - 1, r.end)).toEqual([r.line]);
    expect(await lines(r.chrom, r.end, r.end + 1)).toEqual([]);
  }
});

it("rejects coordinates and name entries that an EG3 TBI or gene search reader cannot use", () => {
  expect(() => pack([])).toThrow(/No transcripts/);
  expect(() => pack([row("chr1", 5, 5, "t")])).toThrow(/coordinates/);
  expect(() => pack([row("chr1", 5, 2 ** 29 + 1, "t")])).toThrow(/CSI/);
  expect(() => pack([row("chr1", 5, 6, "t", "a,b")])).toThrow(/identifier/);
  expect(() => pack([row("chr1", 5, 6, "x\ty")])).toThrow(/identifier/);
  expect(() => pack([row("chr1", 5, 6, "t", "x".repeat(1025))])).toThrow(/too large/);
  expect(() => pack([row("chr1", 5, 6, "x".repeat(256 * 1024 + 1))])).toThrow(/too large/);
});
