import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import NavigationContext from "../../../models/NavigationContext";
import TrackModel from "../../../models/TrackModel";
import { trackOptionMap } from "./defaultOptionsMap";
import { displayModeComponentMap, formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

it("keeps GTEx bigInteract rows with integer values and uses the score column", () => {
  const fields = ["rs34835356/SLC16A11/Artery_Tibial", "1000", "1", "Artery_Tibial",
    "16711680", "chr17", "7039453", "7039454", "rs34835356", ".",
    "chr17", "7041629", "7043923", "SLC16A11", "-"];
  const row = (changes = {}) => ({ rest: Object.assign([...fields], changes).join("\t") });
  const contacts = formatDataByType([
    row(), row({ 0: ".", 1: "0", 2: "3e-5", 10: "scaffold-3" }),
    row({ 1: "" }), row({ 6: "" }), row({ 7: "bad" }), row({ 12: "5" }),
    row({ 10: "" }), {}, { rest: "too\tshort" },
  ], "biginteract");
  expect(contacts).toHaveLength(2);
  expect(contacts[0]).toMatchObject({
    score: 1000,
    locus1: { chr: "chr17", start: 7039453, end: 7039454 },
    locus2: { chr: "chr17", start: 7041629, end: 7043923 },
  });
  expect(contacts[1]).toMatchObject({ score: 0, locus2: { chr: "scaffold-3" } });
});

const row = { chr: "chr1", start: 10, end: 20, 3: "chr1:40-50,-7.25", 4: "Feature A", 5: "#A7226E" };

it("keeps names, literal colors, signed scores and scaffold names in colored interactions", () => {
  const contacts = formatDataByType([
    Object.freeze(row), { ...row, 3: "scaffold-17.1:0-2,1e-3", 5: "rgb(17, 128, 64)" },
    { ...row, 5: "steelblue" }, { ...row, 5: "url(https://example.org/#paint)" },
    { ...row, 4: ".", 5: "unknown" }, { ...row, end: 0 }, { ...row, 3: "chr1:5-5,10" },
    { ...row, 3: "chr1:4-8,NaN" }, { ...row, 3: "chr1:4-8,1e999" }, {},
  ], "longrangecolor");
  expect(contacts).toMatchObject([
    { name: "Feature A", color: "#A7226E", score: -7.25 },
    { locus2: { chr: "scaffold-17.1", start: 0, end: 2 }, color: "rgb(17, 128, 64)", score: 0.001 },
    { color: "steelblue" }, { color: "" }, { name: "", color: "" },
  ]);
  expect(formatDataByType([row], "longrange")).toMatchObject([{ name: "", color: "", score: -7.25 }]);
});

it.each(["heatmap", "square", "arc", "flatarc"])("exports %s SVG with each row’s own color", displayMode => {
  const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 100));
  const visRegion = new DisplayedRegionModel(new NavigationContext("test", [chr]));
  const trackModel = new TrackModel({ type: "longrangecolor", name: "Loops" });
  const formattedData = formatDataByType([{ chr: "chr1", data: [
    Object.freeze(row), { ...row, 3: "chr1:60-70,2", 5: "teal" },
  ] }], trackModel.type);
  const svg = renderToStaticMarkup(displayModeComponentMap.interaction({
    trackModel, formattedData, initialLoad: true, windowWidth: 200,
    trackState: { visWidth: 200, visRegion },
    configOptions: { ...trackOptionMap.longrangecolor.defaultOptions, displayMode, forceSvg: true },
  }));
  const paint = displayMode.endsWith("arc") ? "stroke" : "fill";
  expect(svg).toContain(paint + '="#A7226E"');
  expect(svg).toContain(paint + '="teal"');
  expect(svg).not.toContain('opacity="0"');
});
