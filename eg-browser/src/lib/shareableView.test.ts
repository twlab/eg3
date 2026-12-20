import { expect, it } from "vitest";
import { AppStateSaver } from "wuepgg3-track/src/models/AppSaveLoad";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { shareableView } from "./shareableView";

const signal = { type: "bigwig", url: "https://example.org/a.bw", files: [] };
const remote = {
  type: "dynamic",
  options: { dynamicLabels: ["A", "B"] },
  tracks: [signal, { type: "bedgraph", url: "https://example.org/b.gz", indexUrl: "https://example.org/b.tbi" }],
};

it.each([
  { fileObj: { name: "local.bw" } },
  { files: [{ name: "local.gz" }, { name: "local.gz.tbi" }] },
  { tracks: [{ fileObj: {} }] },
])("keeps only complete portable tracks in downloads and shared views (%#)", local => {
  const mixed = { type: "dynamic", tracks: [signal, local] };
  const tracks = [signal, local, mixed, remote];
  const session = { tracks } as unknown as BrowserSession;
  const expected = structuredClone([signal, remote]);
  const download = JSON.stringify(new AppStateSaver().toObject(session));
  expect(JSON.parse(download).tracks).toEqual(expected);
  expect(shareableView(session).tracks).toEqual(expected);
  expect(mixed.tracks).toEqual([signal, local]);
  expect(session.tracks).toHaveLength(4);
});
