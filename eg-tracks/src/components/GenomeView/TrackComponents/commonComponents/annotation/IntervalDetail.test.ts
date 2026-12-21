import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Rmskv2Feature } from "../../../../../models/Rmskv2Feature";
import IntervalDetail, { type IntervalFeature } from "./IntervalDetail";

function card(type: string, feature: IntervalFeature, dark = false) {
  return renderToStaticMarkup(createElement(IntervalDetail, {
    feature, type, dark, track: "Test track", onClose: () => {},
  }));
}

const locus = { chr: "chr7", start: 27083090, end: 27083315 };

it("keeps the complete BED name distinct from its one-based browser location", () => {
  const html = card("bed", { chr: "chr7", start: 27119595, end: 27136319, 3: "HOXA3|chr7:27135819-27136319", 5: "-" });
  expect(html).toContain("HOXA3|chr7:27135819-27136319");
  expect(html).toContain("chr7:27119596-27136319");
  expect(html).toContain("16,724 bp");
  expect(html).toContain("Reverse strand");
  expect(html).toContain("Copy feature name");
  expect(html).toContain("Copy coordinates");
  expect(html).toContain("Close feature details");
});

it("handles an unnamed one-base interval without treating a color as a name or inventing a strand", () => {
  for (const [type, value] of [["bed", "."], ["bedcolor", "#c00000"]]) {
    const html = card(type, { chr: "chr1", start: 0, end: 1, 3: value });
    expect(html).toContain("BED feature");
    expect(html).toContain("chr1:1-1");
    expect(html).toContain("1 bp");
    expect(html).not.toMatch(/Copy feature name|strand|#c00000/);
  }
});

it("preserves bigBed names, strand, and encoded identifier links", () => {
  const html = card("bigbedcolor", { ...locus, rest: "HOXA3\t0\t+", id: "ENS A&B" });
  expect(html).toContain("HOXA3");
  expect(html).toContain("Forward strand");
  expect(html).toContain("https://www.ensembl.org/Multi/Search/Results?q=ENS%20A%26B");
  expect(card("bigbed", { locus, name: "Test", id: "123.2" })).toContain("https://www.ncbi.nlm.nih.gov/gene/?term=123");
});

it("shows repeat class and converts the legacy per-thousand divergence to a percent", () => {
  const html = card("repeatmasker", { ...locus, label: "MER30", orientation: "-", repClass: "DNA", milliDiv: "110" }, true);
  for (const text of ["MER30", "DNA transposon", "11%", "0.89", "chr7:27083091-27083315", "225 bp",
    "Reverse strand", "Test track", "Copy repeat name", "Close repeat details", 'data-dark="true"']) {
    expect(html).toContain(text);
  }
});

it("reads rmskv2 percentages from raw and formatted data and omits missing values", () => {
  const raw = { ...locus, chromId: 7, uniqueId: "repeat", rest: "MER30\t0\t-\t0\t0\t0,0,0\t1\tDNA\tMER\t11.3" };
  for (const record of [raw, new Rmskv2Feature(raw)]) {
    const html = card("rmskv2", record);
    expect(html).toContain("MER30");
    expect(html).toContain("11.3%");
    expect(html).toContain("Reverse strand");
  }
  expect(card("rmskv2", { ...locus, rest: "Unknown" })).not.toMatch(/NaN|undefined|Divergence/);
});
