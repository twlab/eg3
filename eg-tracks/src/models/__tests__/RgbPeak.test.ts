import { expect, it } from "vitest";
import DataHubParser from "../DataHubParser";
import TrackModel from "../TrackModel";
import { rgbPeak } from "../RgbPeak";

it("uses the BED score and itemRgb, ignoring any extra autoSql columns", () => {
  const record = (color: string, score = "450", fields = 9) => rgbPeak({
    start: 0, end: 50, rest: `peak\t${score}\t-\t0\t50\t${color}\tred`,
  }, fields);
  expect(record("0, 127, 131")).toEqual({
    start: 0, end: 50, name: "peak", strand: "-", score: 450, color: "rgb(0,127,131)",
  });
  expect(record("32767").color).toBe("rgb(0,127,255)");
  expect(record("0,0,0").color).toBe("rgb(0,0,0)");
  for (const value of ["", ".", "0", "-1", "16777216", "256,0,0", "url(#x)", "1,2"]) {
    expect(record(value).color).toBe("blue");
  }
  expect(record("1,2,3", "0", 5)).toMatchObject({ score: 0, color: "blue", strand: "." });
  for (const score of ["-9", ".", "Infinity"]) expect(record("0", score).score).toBe(0);
});

it("preserves a 2022 rgbpeak hub entry through session serialization", () => {
  const [track] = new DataHubParser().getTracksInHub([{
    type: "RGBPeak", name: "Peaks", url: "sample.bb", showOnHubLoad: true,
    options: { height: 73, displayMode: "full", hiddenPixels: 0 },
  }], "Example", "hg38", false, 0, "https://example.org/hg38");
  const restored = TrackModel.deserialize(JSON.parse(JSON.stringify(track.serialize())));
  expect(restored).toMatchObject({
    type: "rgbpeak", name: "Peaks", url: "https://example.org/hg38/sample.bb",
    showOnHubLoad: true, metadata: { genome: "hg38" },
    options: { height: 73, displayMode: "full", hiddenPixels: 0 },
  });
});
