import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { fetchGenomicData } from "../../../getRemoteData/fetchFunctions";
import { displayModeComponentMap } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));
vi.mock("../../../getRemoteData/hicSource", () => ({ HicSource: class {} }));
vi.mock("../../../getRemoteData/BigSourceWorker", () => ({ default: class {} }));
vi.mock("../../../getLocalData/localFetchTypeMap", () => ({ localFetchTypeMap: {} }));
const read = vi.hoisted(() => vi.fn());
vi.mock("../../../getRemoteData/BigSourceWorkerGmod", () => ({
  default: class { getData = read; },
}));

const trackModel = {
  id: "motifs", type: "jaspar", metadata: {}, options: {},
  url: "https://example.org/motifs.bb",
};

async function request(span: number) {
  const [response] = await fetchGenomicData([{
    primaryGenName: "hg38", trackModelArr: [trackModel],
    genomicLoci: [{ chr: "chr1", start: 0, end: span }],
    visData: { visRegion: {} }, bpRegionSize: span, windowWidth: 1000,
  }]);
  return response.fetchResults[0];
}

it("prompts for zoom on wide JASPAR views and reads motifs at 2 bp per pixel", async () => {
  const { errorType } = await request(2001);
  expect(read).not.toHaveBeenCalled();
  for (const [errorInfo, windowWidth, prompt] of [
    [errorType, 1000, /region too large.*zoom in/i],
    [errorType.trim() + " ", 1000, /region too large.*zoom in/i],
    [errorType.trim(), 180, />Zoom in to view</],
  ] as const) {
    const html = renderToStaticMarkup(displayModeComponentMap.error({
      trackModel, trackState: { visWidth: windowWidth * 3 }, windowWidth,
      configOptions: {}, errorInfo,
    }));
    expect(html).toContain('role="status"');
    expect(html).toMatch(prompt);
    expect(html).not.toMatch(/Retry|CORS/);
  }

  const records = [{ chr: "chr1", data: [{ start: 1, end: 12, rest: "M1\t400\t+\tTF" }] }];
  read.mockResolvedValueOnce(records);
  expect(await request(2000)).toMatchObject({ errorType: null, result: records });
  expect(read).toHaveBeenCalledTimes(1);
});
