import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import { localHubTracks } from "./localHub";

const file = (name: string) => new File([], name);
const genes = { type: "refBed", filename: "genes.gz", name: "Genes" };
const signal = { type: "bigWig", filename: "signal.bw", name: "Signal" };

it("restores local track order, style, metadata and searchable refBed file identity", () => {
  const data = file("genes.gz");
  const index = file("genes.gz.tbi");
  const names = file("genes.gz.names.tsv.gz");
  const { tracks, warning } = localHubTracks([
    { ...signal, label: "My signal", options: { color: "red", height: 50 }, flip: true },
    { ...genes, metadata: { genome: "demo", sample: "control" } },
  ], [names, index, file(signal.filename), data, file("hub.config.json")]);
  expect(warning).toBe("");
  expect(tracks[0]).toMatchObject({
    type: "bigwig", name: "Signal", label: "My signal", options: { color: "red", height: 50 }, flip: true,
  });
  expect(tracks[1].metadata).toMatchObject({ sample: "control", genome: "demo" });
  const sources = searchSources(tracks, "demo");
  expect(sources).toHaveLength(1);
  expect(sources[0].local?.data).toBe(data);
  expect(sources[0].local?.index).toBe(index);
  expect(sources[0].local?.names).toBe(names);
});

it("keeps two-file refBed and unrelated sidecars display-only", () => {
  const { tracks, warning } = localHubTracks([genes], [
    file("genes.gz.tbi"), file("other.gz.names.tsv.gz"), file("genes.gz"),
  ]);
  expect(warning).toBe("");
  expect(tracks[0].files).toHaveLength(2);
  expect(searchSources(tracks, "demo")).toEqual([]);
});

it.each([
  ["bedGraph", "test.gz", ".tbi"],
  ["refBed", "test.gz", ".tbi"],
  ["bam", "test.bam", ".bai"],
])("skips %s without its index and still imports matched rows", (type, filename, suffix) => {
  const { tracks, warning } = localHubTracks([{ type, filename }, signal], [file(filename), file(signal.filename)]);
  expect(warning).toContain(filename + suffix);
  expect(tracks.map(t => t.name)).toEqual(["Signal"]);
});

it.each(["genes.gz", "genes.gz.tbi", "genes.gz.names.tsv.gz"])("does not guess between duplicate %s basenames", duplicate => {
  const { tracks, warning } = localHubTracks([genes], [
    file("genes.gz"), file("genes.gz.tbi"), file("genes.gz.names.tsv.gz"), file(duplicate),
  ]);
  expect(tracks).toEqual([]);
  expect(warning).toContain("only one copy");
});

it("can use one file for multiple rows and skips missing tracks in a legacy config", () => {
  const { tracks, warning } = localHubTracks([genes, signal, { ...signal, options: { flip: true } }], [file(signal.filename)]);
  expect(tracks.map(t => t.flip)).toEqual([false, true]);
  expect(warning).toContain("genes.gz");
});

it("diagnoses invalid or unrelated configs without creating empty tracks", () => {
  expect(() => localHubTracks({}, [])).toThrow(/list/);
  const { tracks, warning } = localHubTracks([null, { filename: "signal.bw" }, genes], [file("signal.bw")]);
  expect(tracks).toEqual([]);
  expect(warning).toContain("No tracks matched");
});

it("still opens the three tracks in the published local hub example in config order", () => {
  const path = new URL("../../../docs/static/downloads/local/eg3-local-tracks.zip", import.meta.url);
  const archive = unzipSync(readFileSync(path));
  const entries = JSON.parse(new TextDecoder().decode(archive["hub.config.json"]));
  const { tracks, warning } = localHubTracks(entries, Object.keys(archive).map(file));
  expect(warning).toBe("");
  expect(tracks.map(t => t.label)).toEqual(["Signal A", "Signal B", "Signal B bedGraph"]);
  expect(tracks[2].files.map((f: File) => f.name)).toEqual(["Signal-B.bedGraph.gz", "Signal-B.bedGraph.gz.tbi"]);
});
