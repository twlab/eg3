import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import TwoBitSource from "../../../getRemoteData/TwoBitSource";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import NavigationContext from "../../../models/NavigationContext";
import { SequenceData } from "../../../models/SequenceData";
import Chromosomes from "./Chromosomes";

vi.hoisted(() => { vi.stubGlobal("self", globalThis); });

const nav = new NavigationContext("test", [
  new Feature("chr1", new ChromosomeInterval("chr1", 0, 100)),
]);
const start = new DisplayedRegionModel(nav, 1, 5);
const data = (bases: string) => [new SequenceData(start.getGenomeIntervals()[0], bases)];

function viewer(genomeConfig = {}, width = 100) {
  vi.useFakeTimers();
  const view = new Chromosomes({ genomeConfig, viewRegion: start, width });
  view.setState = update => Object.assign(view.state, update);
  return view;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("renders local bases before inline or remote data and restores the configured source on detach", async () => {
  const remote = vi.spyOn(TwoBitSource.prototype, "getData").mockResolvedValue(data("TTTT"));
  const view = viewer({ twoBitURL: "https://example.org/seq.2bit", fastaSeq: "NCCCC" });
  const local = vi.fn().mockResolvedValue(data("AcgT"));
  view.context = { getData: local };
  view.componentDidMount();
  await vi.advanceTimersByTimeAsync(0);
  expect(local).toHaveBeenCalledWith(start);
  const svg = renderToStaticMarkup(createElement("svg", null, view.renderSequences()));
  expect([...svg.matchAll(/>([a-zA-Z])<\/text>/g)].map(m => m[1]).join("")).toBe("AcgT");
  view.context = undefined;
  view.componentDidUpdate();
  expect(view.state.sequenceData[0].sequence).toBe("CCCC");
  expect(remote).not.toHaveBeenCalled();
  delete view.props.genomeConfig.fastaSeq;
  view.componentDidUpdate();
  await vi.advanceTimersByTimeAsync(0);
  expect(remote).toHaveBeenCalledOnce();
  expect(view.state.sequenceData[0].sequence).toBe("TTTT");
  view.componentWillUnmount();
});

it("discards old reads on replacement and never retries failed local reads remotely", async () => {
  const remote = vi.spyOn(TwoBitSource.prototype, "getData").mockResolvedValue(data("TTTT"));
  const view = viewer({ twoBitURL: "https://example.org/seq.2bit" });
  let finish!: (bases: SequenceData[]) => void;
  view.context = { getData: () => new Promise(resolve => { finish = resolve; }) };
  view.componentDidMount();
  view.context = { getData: async () => data("AAAA") };
  view.componentDidUpdate();
  await vi.advanceTimersByTimeAsync(0);
  finish(data("GGGG"));
  await vi.advanceTimersByTimeAsync(0);
  expect(view.state.sequenceData[0].sequence).toBe("AAAA");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  view.context = { getData: async () => { throw new Error("removed"); } };
  view.componentDidUpdate();
  await vi.advanceTimersByTimeAsync(0);
  expect(error).toHaveBeenCalledOnce();
  expect(view.state.sequenceData).toEqual([]);
  expect(remote).not.toHaveBeenCalled();
  view.componentWillUnmount();
});

it("only reads at base resolution and cancels trailing pan reads on zoom out or unmount", async () => {
  const view = viewer({}, 4);
  const getData = vi.fn().mockResolvedValue(data("ACGT"));
  view.context = { getData };
  view.componentDidMount();
  expect(getData).not.toHaveBeenCalled();
  const update = (width: number, viewRegion = start) => {
    Object.assign(view.props, { width, viewRegion });
    view.componentDidUpdate();
  };
  update(100);
  update(120);
  expect(getData).toHaveBeenCalledOnce();
  update(120, new DisplayedRegionModel(nav, 3, 7));
  update(120, new DisplayedRegionModel(nav, 4, 8));
  await vi.advanceTimersByTimeAsync(250);
  update(120, new DisplayedRegionModel(nav, 5, 9));
  await vi.advanceTimersByTimeAsync(250);
  expect(getData).toHaveBeenCalledTimes(2);
  expect(getData).toHaveBeenLastCalledWith(view.props.viewRegion);
  update(120);
  update(120, new DisplayedRegionModel(nav));
  update(100, new DisplayedRegionModel(nav));
  await vi.advanceTimersByTimeAsync(500);
  expect(getData).toHaveBeenCalledTimes(2);
  expect(view.state.sequenceData).toEqual([]);
  update(100);
  update(100, new DisplayedRegionModel(nav, 6, 10));
  view.componentWillUnmount();
  await vi.advanceTimersByTimeAsync(500);
  expect(getData).toHaveBeenCalledTimes(3);
  expect(view.state.sequenceData).toEqual([]);
});
