import { afterEach, expect, it, vi } from "vitest";
import { capturePangenomeLink, graphPrefix, hasPangenomeLink, takePangenomeLink } from "@/lib/pangenomeLink";
import { comparisonLink, readComparison, type ComparisonView } from "./sharedView";
import { publicTracks, type PublicTrack } from "./publicTracks";
import { walkFields, walkSelection } from "./plot/walkData";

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
    const raw = "1." + btoa(JSON.stringify({ ...view, tracks: [], ...patch })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    expect(() => read(raw)).toThrow(/^Invalid pangenome link\. Ask the sender to copy a new view\.$/);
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
