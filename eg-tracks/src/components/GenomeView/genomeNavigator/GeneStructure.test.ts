import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Gene, { type IdbRecord } from "../../../models/Gene";
import GeneStructure from "./GeneStructure";

const record: IdbRecord = {
  name: "Example",
  id: "TX.1",
  chrom: "chr8",
  strand: "+",
  txStart: 100,
  txEnd: 180,
  cdsStart: 110,
  cdsEnd: 170,
  exonStarts: "100,160,",
  exonEnds: "120,180,",
};

function draw(
  changes: Partial<IdbRecord> = {},
  { start = 0, end = 231, detail = false, dark = false } = {},
) {
  const gene = new Gene({ ...record, ...changes });
  return renderToStaticMarkup(
    createElement(GeneStructure, { gene, start, end, dark, detail }),
  );
}

it("aligns exons on the shared scale with coding segments clipped to each exon", () => {
  const row = draw();
  // 231 bases at one pixel per base, plus a two-pixel inset.
  expect(row).toContain('d="M102 11H122M162 11H182" stroke="#248c92"');
  expect(row).toContain('d="M112 11H122M162 11H172" stroke="#164f80"');
  expect(row).not.toContain("<text");
  expect(draw({ txStart: 160, exonStarts: "160", exonEnds: "180" }))
    .toContain('d="M162 11H182" stroke="#248c92"');
});

it("keeps genomic order on the reverse strand and reverses only intron arrows", () => {
  const reverse = draw({ strand: "-", exonStarts: "160,100", exonEnds: "180,120" });
  expect(reverse).toContain('d="M112 11H122M162 11H172"');
  expect(reverse).toContain("l-3 3l3 3");
  expect(draw()).toContain("l3 3l-3 3");
  expect(draw({ strand: "." })).not.toContain("l-3");
  expect(draw({ exonStarts: "100", exonEnds: "180" })).not.toContain("l-3");
});

it("keeps noncoding exons thin and omits invalid exon data", () => {
  for (const cdsStart of [170, undefined, NaN]) {
    const row = draw({ cdsStart }, { dark: true });
    expect(row).toContain("#45d0bd");
    expect(row).not.toContain("#8bc5ff");
  }
  const missing = draw({ exonStarts: "", exonEnds: undefined });
  expect(missing).not.toMatch(/NaN|Infinity|#248c92|#164f80/);
  expect(draw({}, { start: 100, end: 100 })).toBe("");
});

it("prints one-based labels once per position, including single-base spans", () => {
  const ruler = draw({}, { start: 100, end: 180, detail: true });
  expect(ruler).toContain(">101</text>");
  expect(ruler).toContain(">180</text>");
  const single = draw({}, { start: 105, end: 106, detail: true });
  expect(single.match(/<text /g)).toHaveLength(1);
  expect(single).toContain(">106</text>");
  const pair = draw({}, { start: 105, end: 107, detail: true });
  expect(pair.match(/<text /g)).toHaveLength(2);
  expect(pair).not.toMatch(/NaN|Infinity/);
});
