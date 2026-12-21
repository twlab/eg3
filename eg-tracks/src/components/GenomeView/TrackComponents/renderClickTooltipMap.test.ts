import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Snp from "../../../models/Snp";
import FiberAnnotation from "./bedComponents/FiberAnnotation";
import { createClickTooltipMap } from "./renderClickTooltipMap";
import Vcf from "./VcfComponents/Vcf";

// Render the portal contents in Node without attaching the card to a document.
const map = createClickTooltipMap({ nodeType: 1 } as HTMLElement);
const locus = { chr: "chr7", start: 99, end: 100 };
function render(type: string, props: object) {
  const portal = map[type]({
    ...props, trackModel: { label: "Test track" }, dark: true, pageX: 5, pageY: 5, onClose: () => {},
  });
  const html = renderToStaticMarkup(portal.children);
  expect(html).toContain('data-dark="true"');
  expect(html).toContain("Test track");
  if (!type.endsWith("Modbed")) {
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Copy coordinates");
    expect(html).toContain("Close (Esc)");
  }
  return html;
}

it("shows VCF IDs, alleles, flags and the first ten lazy sample rows in a scrollable table", () => {
  const samples = Object.fromEntries(Array.from({ length: 11 }, (_, i) => ["Donor" + (i + 1), { GT: ["0/1"] }]));
  let reads = 0;
  const vcf = {
    ...locus, ID: ["rs4", "rs9"], REF: "G", ALT: ["C", "T"], QUAL: 0, INFO: { PASS: true, AC: [0, 1] },
    get SAMPLES() { reads++; return samples; },
  };
  const html = render("vcf", { vcf });
  expect(reads).toBe(1);
  for (const value of ["chr7:100-100", "Copy variant name", "/snp/rs4", "/snp/rs9", "C, T", ">0<", ">true<",
    "0,1", "Sample genotypes", "11 samples", "Showing first 10", "Donor10", "0/1"]) {
    expect(html).toContain(value);
  }
  expect(html).not.toContain("Donor11");
});

it("also handles a VCF model with no ID or sample data", () => {
  const html = render("vcf", { vcf: new Vcf({ CHROM: "chr7", POS: 100, REF: "A", ALT: null, ID: null }) });
  expect(html).toContain("VCF variant");
  expect(html).toContain("chr7:100-100");
  expect(html).not.toMatch(/dbSNP|Copy variant name|samples|undefined/);
});

it("shows the same first-base coordinate for a normalized SNP and a model", () => {
  const record = { id: "rs1", seq_region_name: "7", start: 1, end: 1, strand: 1 };
  const normalized = { ...record, chr: "chr7", start: record.start - 1 };
  const model = new Snp(record);
  expect(render("snp", { snp: normalized })).toContain("chr7:1-1");
  expect(render("snp", { snp: model })).toEqual(render("snp", { snp: normalized }));
  expect(map.omeroidr).toBe(map.snp);
});

it("retains raw SNP and reverse-strand JASPAR locations and links", () => {
  const snp = render("snp", { snp: { ...locus, id: "rs123", strand: -1, alleles: ["A", "T"] } });
  for (const text of ["chr7:100-100", "A / T", "Reverse strand", "/snp/?term=rs123"]) expect(snp).toContain(text);
  const jaspar = render("jaspar", { feature: { ...locus, rest: "MA0001.1\t250\t-\tAGL3" } });
  for (const text of ["AGL3", "250", "MA0001.1.rc.svg", "MA0001.1/?revcomp=1"]) expect(jaspar).toContain(text);
});

it("keeps hammock fields and score emphasis and looks up categorical names", () => {
  const hammock = render("hammock", {
    feature: { ...locus, 3: "name:'Peak',strand:'<',scorelst:[4,0],tissue:'liver'" },
    configOptions: { scoreNames: ["Signal", "Count"], scoreIndex: 1 },
  });
  for (const text of ["Peak", "Reverse strand", "Signal", "Count", "<strong>0</strong>", "liver"]) {
    expect(hammock).toContain(text);
  }
  const category = render("categorical", {
    feature: { ...locus, 3: "P" }, configOptions: { category: { P: { name: "Promoter" } } },
  });
  expect(category).toContain("Promoter");
  expect(category).toContain("Copy feature name");
});

it("preserves all three BAM alignment rows with identical left offsets", () => {
  const feature = {
    locus, name: "Test read", getAlignment: () => ({ reference: "AC-G", lines: "|| |", read: "ACTG" }),
  };
  expect(render("bam", { feature })).toContain("Ref  AC-G\n     || |\nRead ACTG");
});

it("keeps Modbed hover noninteractive and shows zeros in read and bar modes", () => {
  const feature = { getName: () => "Test read" };
  const normal = render("normModbed", { feature, bs: 0 });
  const bar = render("barModbed", { feature, onCount: 0, total: 8, onPct: 0 });
  for (const html of [normal, bar]) {
    expect(html).toContain('role="tooltip"');
    expect(html).toContain("Test read");
    expect(html).not.toContain("<button");
  }
  expect(normal).toContain("Position 0");
  expect(bar).toContain("0/8 (0.00%)");
});

it("sends no offset for a collapsed Modbed read, but retains a real offset of zero", () => {
  const renderTooltip = vi.fn();
  const feature = { getName: () => "Test read", ons: [0], offs: [1], strand: "+" };
  function hover(width: number, isMinimal = false) {
    const { props } = new FiberAnnotation({
      placement: { feature, xSpan: [0, width], visiblePart: { relativeStart: 0, relativeEnd: 10 } },
      renderTooltip, rowHeight: 20, displayMode: "auto", isMinimal,
    }).render()!;
    return props.onMouseEnter ?? props.children.flat().find(child => child?.props?.onMouseEnter).props.onMouseEnter;
  }
  const event = {};
  hover(100, true)(event);
  expect(renderTooltip).toHaveBeenLastCalledWith(event, feature);
  hover(100)(event);
  expect(renderTooltip).toHaveBeenLastCalledWith(event, feature, 0, "norm");
  hover(2)(event);
  expect(renderTooltip).toHaveBeenLastCalledWith(event, feature, undefined, "bar", 1, 0.5, 2);
});
