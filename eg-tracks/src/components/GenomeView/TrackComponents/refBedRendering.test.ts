import { expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import FeatureArranger from "../../../models/FeatureArranger";
import NavigationContext from "../../../models/NavigationContext";
import { renderToStaticMarkup } from "react-dom/server";
import TrackModel from "../../../models/TrackModel";
import { getTrackConfig } from "../../../trackConfigs/config-menu-models.tsx/getTrackConfig";
import ItalicizeTextConfig from "../../../trackConfigs/config-menu-components.tsx/ItalicizeTextConfig";
import HiddenPixelsConfig from "../../../trackConfigs/config-menu-components.tsx/HiddenPixelsConfig";
import HideMinimalItemsConfig from "../../../trackConfigs/config-menu-components.tsx/HideMinimalItemsConfig";
import { trackOptionMap } from "./defaultOptionsMap";
import { displayModeComponentMap, formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

it.each(["refBed", "bigGenePred"])("offers reference gene controls and defaults on %s", type => {
  const config = (kind: string) => getTrackConfig(new TrackModel({ type: kind, name: "Genes" }));
  const reference = config("geneAnnotation");
  const file = config(type);
  expect(file.getMenuComponents()).toEqual(expect.arrayContaining([
    ItalicizeTextConfig, HiddenPixelsConfig, HideMinimalItemsConfig,
  ]));
  expect(file.getMenuComponents()).toEqual(reference.getMenuComponents());
  expect(file.getOptions()).toEqual(reference.getOptions());
});

const record = Object.freeze({
  chr: "1", start: 100, end: 200, 3: "110", 4: "190", 5: "+",
  6: "Example", 7: "tx1", 8: "coding", 9: "100,180,", 10: "120,200,",
});

it("applies gene label and visibility options to refBed features", () => {
  const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 500));
  const visRegion = new DisplayedRegionModel(new NavigationContext("test", [chr]));
  const { defaultOptions, getGenePadding, ROW_HEIGHT } = trackOptionMap.refbed;
  const render = (options: Record<string, unknown>) => renderToStaticMarkup(displayModeComponentMap.full({
    trackModel: { id: "test", type: "refbed", options },
    formattedData: formatDataByType([record], "refbed"),
    trackState: { visRegion, visWidth: 500, viewWindow: { start: 0, end: 500 } },
    configOptions: { ...defaultOptions, ...options },
    windowWidth: 500, legendWidth: 100, getGenePadding, ROW_HEIGHT,
  }).component);
  expect(render({ italicizeText: true })).toMatch(/font-style="italic"[^>]*>Example<\/text>/);
  expect(render({ hiddenPixels: 101 })).not.toContain("Example");
  expect(render({ maxRows: 1 })).toContain("<rect");
  expect(render({ maxRows: 1, hideMinimalItems: true })).not.toContain("<rect");
});

it("keeps the assembly chromosome from a refBed locus group", () => {
  function render(records: any[]) {
    const genes = formatDataByType(records, "refbed");
    if (!Array.isArray(genes)) throw new Error("Could not format refBed data");
    return genes[0].locus.chr;
  }
  expect(render([{ chr: "1", data: [record] }])).toBe("1");
  expect(render([{ chr: "chr1", data: [record] }])).toBe("chr1");
  expect(render([record])).toBe("chr1");
});

it("places distinct isoforms with the same span once per transcript", () => {
  const genes = formatDataByType([
    record, { ...record, 7: "tx2", 9: "100,170," }, { ...record },
  ], "refbed");
  if (!Array.isArray(genes)) throw new Error("Could not format refBed data");
  const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 500));
  const region = new DisplayedRegionModel(new NavigationContext("test", [chr]));
  const result = new FeatureArranger().arrange(
    genes, region, 500, 0, 0.5, undefined, { start: 0, end: 500 },
  );
  expect(result.placements).toMatchObject([
    { feature: { id: "tx1" } }, { feature: { id: "tx2" } },
  ]);
  expect(result.numRowsAssigned).toBe(2);
});

it("renders frozen bigGenePred records in their matching region with CDS and UTRs", () => {
  const chr = "NC_000001.11";
  const gene = Object.freeze({
    start: 100, end: 200,
    rest: ["tx1", "0", "-", "110", "190", "0", "2", "20,20,", "0,80,",
      "Example", "cmpl", "cmpl", "0,2,", "coding", "Gene", "Example", "coding"].join("\t"),
  });
  const records = [{ chr, data: [gene, { ...gene, rest: "bad" }] }];
  const regions = [[{ chr, start: 90, end: 130 }], [{ chr: "chr1", start: 90, end: 130 }]];
  const groups = formatDataByType(records, "biggenepred", true, regions);
  expect(groups).toMatchObject([[{
    id: "tx1", name: "Example", strand: "-", locus: { chr, start: 100, end: 200 },
    translated: [{ start: 110, end: 120 }, { start: 180, end: 190 }],
    utrs: [{ start: 100, end: 110 }, { start: 190, end: 200 }],
  }], []]);

  const feature = new Feature(chr, new ChromosomeInterval(chr, 0, 500));
  const visRegion = new DisplayedRegionModel(new NavigationContext("test", [feature]));
  const { defaultOptions, getGenePadding, ROW_HEIGHT } = trackOptionMap.biggenepred;
  const { component } = displayModeComponentMap.full({
    trackModel: { id: "test", type: "biggenepred", options: {} },
    formattedData: formatDataByType(records, "biggenepred"),
    trackState: { visRegion, visWidth: 1000, viewWindow: { start: 200, end: 400 } },
    configOptions: { ...defaultOptions, forceSvg: true },
    windowWidth: 500, legendWidth: 100, getGenePadding, ROW_HEIGHT,
  });
  const svg = renderToStaticMarkup(component);
  // The transcript fills the view. Its first exon ends at x=240 and
  // its second starts at x=360. The label should sit between them.
  expect(svg).toMatch(/<text x="244" y="9"[^>]*>Example<\/text>/);
  expect(svg).toMatch(/<rect x="242" y="0"[^>]*opacity="1"/);
  expect(svg).toContain("<polyline");
});
