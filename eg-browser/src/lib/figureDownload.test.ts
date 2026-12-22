import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { figureArchive } from "./figureArchive";
import { downloadFigure, figureName, needsUnicodeFont, pdfIssue, pngIssue } from "./figureDownload";

it("names downloads from titles or genomic coordinates without path separators or duplicate extensions", () => {
  expect(figureName("hg38", "chr17:1-50", "   TP53 / α cells.pdf ")).toBe("TP53-α-cells");
  expect(figureName("hg38", "chr17:7,660,000-7,690,000", "  ")).toBe("hg38-chr17-7660000-7690000");
  expect(figureName("", "", ".\\../ ")).toBe("EG3-figure");
  expect(figureName("", "", "CON")).toBe("EG3-CON");
  expect(new TextEncoder().encode(figureName("", "", "基因".repeat(100))).length).toBeLessThan(250);
});

it.each(["svg", "pdf", "png"] as const)("keeps exactly the %s export and its UTF-8 record together", async format => {
  const stem = figureName("", "", "../../" + "𠮷".repeat(100));
  const name = stem + "." + format;
  const record = { file: name, tracks: [{ label: "β-cell 基因" }] };
  const bytes = new Uint8Array(1024 * 1024 + 6);
  bytes.set([0, 255, 3, 127], bytes.length - 8);
  const zip = await figureArchive(new Blob([bytes]), format, stem, record);
  expect(zip.type).toBe("application/zip");
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(files)).toEqual([name, stem + ".figure.json"]);
  expect(Object.keys(files).every(path => !path.includes("/") && Buffer.byteLength(path) <= 255)).toBe(true);
  expect(Buffer.from(files[name]).equals(bytes)).toBe(true);
  expect(new TextDecoder().decode(files[stem + ".figure.json"])).toBe(JSON.stringify(record, null, 2) + "\n");
});

it("rejects unsafe ZIP paths even if a caller bypasses figureName", async () => {
  for (const stem of ["../data", "sub\\data", "C:tracks", "𠮷".repeat(65)]) {
    await expect(figureArchive(new Blob(["<svg/>"]), "svg", stem, {})).rejects.toThrow(/title/);
  }
});

it("checks both pixel count and maximum edge after scaling", () => {
  expect(pngIssue({ width: 4000, height: 2000 }, 2)).toBe("");
  expect(pngIssue({ width: 4001, height: 2000 }, 2)).toMatch(/32 megapixels/);
  expect(pngIssue({ width: 100, height: 8192 }, 2)).toBe("");
  expect(pngIssue({ width: 100, height: 8193 }, 2)).toMatch(/16,384/);
  expect(pngIssue({ width: 100, height: 100 }, NaN)).toBeTruthy();
});

it("rejects oversized or empty exports before allocating browser resources", async () => {
  const figure = { svg: "<svg/>", width: 1200, height: 19201 };
  await expect(downloadFigure(figure, "pdf", "tracks", 1)).rejects.toThrow(/19,200/);
  await expect(downloadFigure(figure, "png", "tracks", 1)).rejects.toThrow(/Reduce the scale/);
  await expect(downloadFigure(figure, "pdf", "tracks", 1, {})).rejects.toThrow(/19,200/);
  await expect(downloadFigure(figure, "png", "tracks", 1, {})).rejects.toThrow(/Reduce the scale/);
  await expect(downloadFigure({ ...figure, width: 0 }, "svg", "tracks", 1)).rejects.toThrow(/empty/);
});

it("offers SVG and PNG when the built-in PDF font would corrupt text", async () => {
  expect(needsUnicodeFont("hg38 · café −2.8")).toBe(false);
  expect(needsUnicodeFont("β-cell")).toBe(true);
  expect(needsUnicodeFont("基因")).toBe(true);
  const figure = { svg: "<svg/>", width: 800, height: 240, unsupportedPdfText: true };
  expect(pdfIssue(figure)).toMatch(/SVG or PNG/);
  expect(pngIssue(figure, 4)).toBe("");
  await expect(downloadFigure(figure, "pdf", "labels", 1)).rejects.toThrow(/PDF font/);
});
