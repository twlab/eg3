import { expect, it, vi } from "vitest";
import { AppStateSaver } from "wuepgg3-track/src/models/AppSaveLoad";
import browser, { createSession, type BrowserSession } from "./redux/slices/browserSlice";
import { parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";
import GenomeSerializer from "wuepgg3-track/src/genome-hub/GenomeSerializer";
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

vi.mock("wuepgg3-track", () => ({ generateUUID: () => "ruler" }));

it("shares only the active highlights without local return locations or inactive tags", () => {
  const session = {
    tracks: [],
    highlights: [{ start: 1, end: 5, tag: "shown" }],
    regionSetMemory: { genome: { position: "chr7:100-200", highlights: [{ tag: "private" }] } },
  } as unknown as BrowserSession;
  for (const view of [shareableView(session), new AppStateSaver().toObject(session)]) {
    expect(view).toMatchObject({ highlights: session.highlights });
    expect(JSON.stringify(view)).not.toMatch(/regionSetMemory|chr7:100-200|private/);
  }
});

it("saves the site assembly ID without copying a hosted FASTA into sessions or shared data", () => {
  const url = "https://hosted.example.org/dna.fa";
  const config = parseSiteGenome({
    id: "pilot", defaultRegion: "chr1:1-40", chromosomes: [{ name: "chr1", length: 100 }],
    publicFasta: { url, fai: url + ".fai" },
  }, "pilot");
  const genome = GenomeSerializer.serialize(config);
  expect(genome.publicFasta?.url).toBe(url);
  const state = browser(undefined, createSession({ id: "sample", genome }));
  const session = state.sessions.entities.sample!;
  expect(shareableView(session).genomeId).toBe("pilot");
  for (const view of [session, shareableView(session), new AppStateSaver().toObject(session)]) {
    expect(JSON.stringify(view)).not.toMatch(/publicFasta|hosted\.example/);
  }
});
