import { afterEach, expect, it, vi } from "vitest";
import G3dFile from "../../../../getRemoteData/g3dFileV2";
import ChromosomeInterval from "../../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import Feature from "../../../../models/Feature";
import NavigationContext from "../../../../models/NavigationContext";
import { atomInFilterRegions } from "./binning";
import { g3dParser } from "./helpers-3dmol";
import ThreedmolContainer from "./ThreedmolContainer";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function linkedViewer(viewRegion?: DisplayedRegionModel, geneFor3d?: Feature) {
  vi.stubGlobal("window", { $3Dmol: { builtinColorSchemes: {} }, scrollX: 20, scrollY: 150 });
  const view = new ThreedmolContainer({
    viewRegion, geneFor3d, g3dtrack: { url: "https://example.org/test.g3d" },
  } as ConstructorParameters<typeof ThreedmolContainer>[0]);
  view.setState = (update, done) => {
    Object.assign(view.state, update);
    done?.();
  };
  const setStyle = vi.fn();
  view.viewer = { render: vi.fn(), setStyle };
  view.setState({ resolution: 100, modelDisplayConfig: { maternal: true } });
  view.atomStartsByChrom = { 100: { maternal: { chr1: [0, 100, 400] } } };
  return { view, setStyle };
}

it("highlights all visible segments, even a single bin and two separated loci on one chromosome", () => {
  const context = new NavigationContext("set", [
    new Feature("A", new ChromosomeInterval("chr1", 40, 100)),
    new Feature("B", new ChromosomeInterval("chr1", 400, 430)),
  ]);
  const { view, setStyle } = linkedViewer(new DisplayedRegionModel(context, 40, 65));
  expect(view.viewRegionToRegions()).toEqual([
    { chrom: "chr1", start: 80, end: 100 },
    { chrom: "chr1", start: 400, end: 405 },
  ]);
  view.highlightRegions();
  expect(setStyle).toHaveBeenCalledTimes(3); // reset plus the two distinct bins
  for (const range of ["1-1", "3-3"]) {
    expect(setStyle).toHaveBeenCalledWith(
      { chain: "chr1", resi: [range], properties: { hap: "maternal" } },
      { sphere: expect.objectContaining({ color: "#ffff00" }) },
    );
  }
});

it("keeps bin boundaries half-open and skips gaps when styling the linked region", () => {
  const { view, setStyle } = linkedViewer();
  const trace = { cartoon: { style: "trace", thickness: 1 } };
  const style = (start: number, end: number) =>
    view.styleRegionBins([{ chrom: "chr1", start, end }], trace);
  expect(style(200, 400)).toBe(false);
  expect(style(500, 600)).toBe(false);
  expect(setStyle).not.toHaveBeenCalled();
  expect(style(99, 101)).toBe(true);
  expect(setStyle).toHaveBeenCalledWith(expect.objectContaining({ resi: ["1-2"] }), trace);
  const atom = { chain: "chr1", properties: { start: 100 } };
  expect(atomInFilterRegions(atom, { chr1: [[0, 100]] }, 100)).toBe(false);
  expect(atomInFilterRegions(atom, { chr1: [[170, 180]] }, 100)).toBe(true);
});

it("places segment actions relative to the clicked panel after scrolling or docking", () => {
  const { view } = linkedViewer();
  view.myRef = { current: { parentElement: { getBoundingClientRect: () => ({ left: 500, top: 140 }) } } };
  const atoms = g3dParser({
    first: { chr1: { start: [0, 100], x: [10, 20], y: [20, 30], z: [0, 10] } },
  }, view.setAtomClickable);
  const atom = atoms["first"][1];
  const thumbnail = { modelToScreen: vi.fn(() => ({ x: 580, y: 400 })) };
  atom.callback(atom, thumbnail);
  expect(thumbnail.modelToScreen).toHaveBeenCalledWith(atom);
  expect(view.state).toMatchObject({ hoveringAtom: atom, hoveringX: 60, hoveringY: 110 });
});

it("queues a gene clicked during lazy loading and keeps viewer instances independent", async () => {
  const context = new NavigationContext("chr1", [
    new Feature("chr1", new ChromosomeInterval("chr1", 0, 500)),
  ]);
  const gene = new Feature("A", new ChromosomeInterval("chr1", 40, 100));
  const first = linkedViewer(new DisplayedRegionModel(context), gene).view;
  const second = linkedViewer(new DisplayedRegionModel(context), gene).view;
  const createViewer = vi.fn((_el, _config) => ({
    linkViewer: vi.fn(), clear: vi.fn(), spin: vi.fn(), stopAnimate: vi.fn(),
    getCanvas: () => ({ remove: vi.fn() }),
  }));
  first.mol.createViewer = second.mol.createViewer = createViewer;
  vi.spyOn(G3dFile.prototype, "getMetaData").mockResolvedValue({ resolutions: [100] });
  await Promise.all([first.componentDidMount(), second.componentDidMount()]);
  expect(new Set(createViewer.mock.calls.map(([, config]) => config.id)).size).toBe(4);
  expect(Object.values(first.state.myShapes)[0].label).toBe("A");
  first.componentWillUnmount();
  expect(first.viewer.clear).toHaveBeenCalledOnce();
  expect(second.viewer.clear).not.toHaveBeenCalled();
  expect(Object.values(second.state.myShapes)[0].label).toBe("A");
  second.componentWillUnmount();
});
