import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import Feature from "../../../../models/Feature";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import NavigationContext from "../../../../models/NavigationContext";
import type TrackModel from "../../../../models/TrackModel";
import RulerComponent from "./RulerComponent";

vi.hoisted(() => { vi.stubGlobal("self", globalThis); });
vi.mock("../commonComponents/HoverToolTips/HoverToolTip", () => ({ default: () => null }));

const first = new ChromosomeInterval("chr1", 200, 400);
const set = new NavigationContext("Set", [
  new Feature("First", first, "+"),
  new Feature("Reverse", new ChromosomeInterval("chr2", 2000, 2200), "-"),
  new Feature("Repeat", first, "+"),
]);
set._isRegionSet = true;

function ruler(context: NavigationContext, width: number, forceSvg: boolean, start = 0, end = width) {
  const region = new DisplayedRegionModel(context);
  const band = { chrom: "chr1", chromStart: 0, chromEnd: 500, name: "p36.33", gieStain: "gneg" };
  return renderToStaticMarkup(createElement(RulerComponent, {
    viewRegion: region, selectedRegion: region, viewWindow: { start, end }, width,
    windowWidth: end - start, legendWidth: 120, genomeConfig: { cytobands: { chr1: [band] } },
    trackModel: { type: "ruler", options: {} } as TrackModel, updatedLegend: null,
    options: { forceSvg, packageVersion: !forceSvg },
  }));
}

it.each([false, true])("keeps the ruler and exported SVG in region order (forceSvg %s)", forceSvg => {
  const html = ruler(set, 1154, forceSvg);
  expect(html).not.toMatch(/Repeat|p36.33|TrackLegend-chrLabel/);
  expect([...html.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map(m => m[1])).toEqual([
    "chr1 →", "chr2 ←", "chr1 →", "200", "300", "2200", "2100", "200", "300",
  ]);
});

it("omits labels rather than clipping at a region or screenshot edge", () => {
  expect(ruler(set, 60, true)).not.toContain("<text");
  const slice = ruler(set, 900, true, 280, 620);
  expect(slice).toContain("chr2 ←");
  expect(slice).not.toContain("chr1 →");
});

it("leaves ordinary chromosome labels and bands intact", () => {
  const genome = new NavigationContext("Genome", [new Feature("chr1", first)]);
  const html = ruler(genome, 300, true);
  expect(html).toContain("p36.33");
  expect(html).toContain('class="TrackLegend-chrLabel">chr1');
});

it("keeps dense windows from painting over the plot, while retaining isolated boundaries", () => {
  const dense = new NavigationContext("Dense", Array.from({ length: 1000 }, (_, i) =>
    new Feature(String(i), first, "+")));
  dense._isRegionSet = true;
  const html = ruler(dense, 1000, true);
  expect(html.match(/<line\b/g)!.length).toBeLessThan(150);
  expect(html).not.toContain("<rect");
  const view = new DisplayedRegionModel(dense);
  expect(new LinearDrawingModel(view, 1000).regionDividers(view)).toEqual([]);

  // At this scale the middle two features are only a pixel wide.
  const small = new ChromosomeInterval("chr1", 0, 1);
  const mixed = new NavigationContext("Mixed", [first, small, small, first].map(
    (locus, i) => new Feature(String(i), locus)));
  const regions = new DisplayedRegionModel(mixed);
  expect(new LinearDrawingModel(regions, 402).regionDividers(regions)).toEqual([200, 202]);
});
