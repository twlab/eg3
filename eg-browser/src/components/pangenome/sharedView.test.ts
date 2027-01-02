import { afterEach, expect, it, vi } from "vitest";
import { capturePangenomeLink, graphPrefix, hasPangenomeLink, takePangenomeLink } from "@/lib/pangenomeLink";
import { comparisonLink, readComparison, type ComparisonView } from "./sharedView";
import { publicTracks, type PublicTrack } from "./publicTracks";
import { hprcStart } from "./hprc";
import { initialWalkInterval, walkFields, walkSelection } from "./plot/walkData";

const base = "https://browser.example/eg/?genome=old&blob=secret#session=private";
const locus = { contig: "chr6", start: 31502000, end: 31505200 };
const view: ComparisonView = {
  assembly: "hg38", graph: "hprc-2.1", position: "chr6:31502001-31505200",
  lanes: ["HG00438#2", "HG00438#1"], mode: "tube", overlay: false, layers: ["rna", "ont"],
};
const tracks: PublicTrack[] = [{ name: "H3K4me3 α", inputs: [
  { lane: view.lanes[0], format: "bed", url: "https://lab.example/a.bed" },
  { lane: view.lanes[1], format: "bigbed", url: "https://lab.example/b.bb" },
] }];
const payload = (link: string) => new URL(link).hash.slice(graphPrefix.length);
function rawPayload(patch: object) {
  const bytes = new TextEncoder().encode(JSON.stringify({ ...view, tracks: [], ...patch }));
  return "1." + btoa(String.fromCharCode(...bytes)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

afterEach(() => {
  takePangenomeLink();
  vi.unstubAllGlobals();
});

it("opens only the current locus on this mirror and preserves lane order and selected tracks", () => {
  const link = comparisonLink(base, view, tracks);
  expect(link).not.toMatch(/blob|secret|private|session=|lab\.example/);
  const url = new URL(link);
  expect(url.origin + url.pathname).toEqual("https://browser.example/eg/");
  expect([...url.searchParams.entries()]).toEqual([["genome", "hg38"], ["position", view.position]]);
  const restored = readComparison(payload(link), "hg38", locus);
  expect(restored.view).toEqual(view);
  expect(publicTracks(restored.custom, restored.view.lanes)).toEqual(tracks);
  expect(readComparison(payload(comparisonLink(base, view, [])), "hg38", locus).custom).toEqual([]);
});

it("opens the MICB insertion and the pinned PTPRN2 donor site as shareable comparisons", () => {
  const micb = hprcStart("insertion");
  const alu = hprcStart("ptprn2");
  expect(micb.shared.view).toMatchObject({ mode: "walks", lanes: ["HG00438#1", "HG00438#2"] });
  expect(walkFields(initialWalkInterval(micb.locus))).toMatchObject({ gap: true, from: "31498631" });
  expect(alu.shared.view).toMatchObject({
    mode: "epigenome", lanes: ["HG00438#2", "HG00438#1"], cpg: { row: 0, key: 157558158 },
  });
  for (const { locus, shared } of [micb, alu]) {
    const link = comparisonLink(base, shared.view, []);
    expect(readComparison(payload(link), "hg38", locus)).toEqual(shared);
  }
});

it("restores the native views, a sequence insertion, default or pinned overview and walk queries", () => {
  const cases: ComparisonView[] = [
    { ...view, mode: "epigenome", overlay: true, lanes: ["HG00438#1"] },
    { ...view, mode: "sequence", site: 2 * 31504248 },
    { ...view, mode: "variants", density: { metric: "nodes", pin: { contig: "chr17", bin: 45 } } },
    { ...view, mode: "linear", density: { metric: "branches", pin: null } },
    { ...view, mode: "walks", walk: { start: 31504248, end: 31504248 } },
    { ...view, graph: "example-1", assembly: "t2t-chm13-v2.0", layers: [] },
  ];
  for (const c of cases) expect(readComparison(payload(comparisonLink(base, c, [])), c.assembly, locus).view).toEqual(c);
});

it("keeps insertion sites distinct from intervals at both edges of the walk window", () => {
  for (const request of [{ start: locus.start + 1, end: locus.start + 1 },
    { start: locus.end - 1, end: locus.end - 1 }, locus]) {
    expect(walkSelection(walkFields(request), locus)).toEqual({ start: request.start, end: request.end });
  }
  expect(walkSelection(walkFields({ start: locus.start, end: locus.start }), locus)).toBeUndefined();
  expect(walkSelection(walkFields({ start: locus.end, end: locus.end }), locus)).toBeUndefined();
  expect(walkSelection({ from: "", to: "3", gap: false }, locus)).toBeUndefined();
});

it("round-trips pinned CpGs in either lane, including chromosome start and reversed graph nodes", () => {
  const bounds = { contig: "chr6", start: 0, end: 150_000 };
  for (const key of [0, bounds.end - 2, "150521309+:15/150521309+:16", "13−:4/13−:5", "121+:3/122−:1"]) {
    for (const row of [0, 1]) {
      const pinned: ComparisonView = { ...view, mode: "epigenome", position: "chr6:1-150000",
        lanes: view.lanes.slice(0, row + 1), cpg: { row, key } };
      const restored = readComparison(payload(comparisonLink(base, pinned, [])), "hg38", bounds);
      expect(restored.view).toEqual(pinned);
      expect(restored.custom).toEqual([]);
    }
  }
});

it("rejects out-of-scope, malformed or extended CpG pins before loading a graph", () => {
  const pin = { row: 1, key: locus.start };
  const read = (patch: object, region = locus) =>
    readComparison(rawPayload({ mode: "epigenome", cpg: pin, ...patch }), "hg38", region);
  for (const patch of [
    { mode: "tube" }, { mode: "sequence" }, { mode: "walks" }, { graph: "example-1" },
    { lanes: [view.lanes[0]] }, { density: { metric: "nodes" } }, { site: 2 * locus.start },
  ]) expect(() => read(patch)).toThrow(/Invalid/);
  expect(() => read({ position: "chr6:1-150001" }, { ...locus, start: 0, end: 150001 })).toThrow(/Invalid/);
  for (const cpg of [null, [], {}, { row: 0 }, { key: locus.start }, { ...pin, score: 62 }, { ...pin, url: "private" }]) {
    expect(() => read({ cpg })).toThrow(/Invalid/);
  }
  for (const row of [-1, 2, .5, "0", null]) expect(() => read({ cpg: { ...pin, row } })).toThrow(/Invalid/);
  for (const key of [
    null, true, {}, ["1+:1/2+:1"], locus.start - 1, locus.start + .5, locus.end - 1, String(locus.start),
    "1+:1", "0+:1/2+:1", "01+:1/2+:1", "1+:0/2+:1", "1+:01/2+:1", "1-:1/2+:1",
    "1+:1/2+:1\n", "1+:1/1+:1", "1+:1/1−:2", "1+:1/2+:2", "1+:1/1+:3",
    "9007199254740991+:1/2+:1", "1+:9007199254740992/2+:1", "1+:1/" + "8".repeat(60) + "−:1",
  ]) expect(() => read({ cpg: { ...pin, key } })).toThrow(/Invalid/);
});

it("rejects malformed links, unsupported graph inputs, mismatched windows and untrusted track overrides", () => {
  const read = (raw: string) => readComparison(raw, "hg38", locus);
  for (const patch of [
    { assembly: "hg19" }, { position: "chr6:1-2" }, { graph: "https://lab.example/other.db" },
    { lanes: [] }, { lanes: ["a#1", "a#1"] }, { lanes: [null] }, { mode: "unknown" },
    { graph: "example-1" }, { overlay: "true" }, { layers: ["constructor"] }, { layers: ["rna", "rna"] },
    { density: { metric: "nodes", url: "secret" } }, { density: { metric: "nodes", pin: { contig: "chrM", bin: -1 } } },
    { mode: "sequence", site: 2 * locus.end }, { mode: "walks", walk: { start: 1, end: 2 } },
    { tracks: [{ name: "Peaks", inputs: [{ lane: view.lanes[0], url: "https://lab.example/a?token=secret", format: "bed" }] }] },
  ]) {
    expect(() => read(rawPayload(patch))).toThrow(/^Invalid pangenome link\. Ask the sender to copy a new view\.$/);
  }
  for (const bad of ["", "abc", "2.AB", "1.!", "1." + "a".repeat(8192)]) expect(() => read(bad)).toThrow(/Invalid/);
  expect(() => comparisonLink(base, view, Array(9).fill(tracks[0]))).toThrow(/too long/);
  expect(() => comparisonLink(base + "x", view, [{ name: "x".repeat(8500), inputs: [] }])).toThrow(/too long/);
});

it("consumes the fragment once before startup and leaves unrelated links alone", () => {
  const location = new URL(comparisonLink(base, view, tracks));
  const replaceState = vi.fn();
  vi.stubGlobal("window", { location, history: { state: {}, replaceState } });
  capturePangenomeLink();
  expect(replaceState).toHaveBeenCalledWith({}, "", location.pathname + location.search);
  expect(hasPangenomeLink()).toBe(true);
  expect(takePangenomeLink()).toBe(payload(location.href));
  expect(takePangenomeLink()).toBeUndefined();
  location.searchParams.set("hub", "other");
  capturePangenomeLink();
  expect(hasPangenomeLink()).toBe(false);
  location.hash = "session=keep";
  capturePangenomeLink();
  expect(replaceState).toHaveBeenCalledTimes(2);
});
