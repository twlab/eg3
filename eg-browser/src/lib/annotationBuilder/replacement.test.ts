import { expect, it } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import type { BrowserSession } from "../redux/slices/browserSlice";
import { restoreTracks, trackGroups } from "../rememberedFiles/tracks";
import { replaceableGenes, replaceGeneTrack } from "./replacement";

const genome = { name: "Local sample", id: "sample-v1", chromosomes: [{ name: "A", length: 100 }] };
function track(id: string, label: string): ITrackModel {
  const files = ["", ".tbi", ".names.tsv.gz"].map(suffix => new File([id], "genes.gz" + suffix));
  return { id, type: "refbed", name: "genes.gz", label, files, fileObj: files[0],
    url: "", metadata: { genome: genome.name }, isSelected: false };
}

it("offers indexed local genes on the current assembly and distinguishes duplicate labels", () => {
  const a = track("a", "My genes");
  const b = track("b", "My genes");
  const rows = [
    a, { ...b, metadata: { genome: genome.id } }, { ...a, id: "c", url: "https://example.org/genes" },
    { ...a, id: "d", metadata: { genome: "other" } }, { ...a, id: "e", files: [a.fileObj as File] },
    { ...a, id: "f", tracks: [b] }, { ...a, id: "g", fileObj: new Blob() },
    { ...a, id: 1 }, { ...a, id: "1" },
  ];
  expect(replaceableGenes(rows, genome)).toEqual([
    { key: "a", index: 0, label: "My genes" }, { key: "b", index: 1, label: "My genes" },
  ]);
});

it("replaces one row and both indexes together without reconnecting a same-name saved copy", () => {
  const current = {
    ...track("old", "Genes"),
    metadata: { genome: genome.name, sample: "X" }, isSelected: true, flip: true,
    options: { label: "Version one", searchIndex: "old", height: 57, color: "teal" },
  };
  const before = [track("left", "Left"), current, track("right", "Right")];
  const saved = trackGroups({ tracks: before } as BrowserSession);
  const next = track("new", "Version two");
  const after = replaceGeneTrack(before, 1, next);
  expect(after[0]).toBe(before[0]);
  expect(after[2]).toBe(before[2]);
  expect(after[1]).toMatchObject({
    id: "new", name: "genes.gz", label: "Version two", flip: true, isSelected: true,
    options: { label: "Version two", height: 57, color: "teal" }, metadata: { genome: genome.name, sample: "X" },
  });
  expect(after[1].options).not.toHaveProperty("searchIndex");
  expect(current.options.label).toBe("Version one");
  const source = searchSources(after, genome.name)[1];
  const [data, index, names] = next.files as File[];
  expect(source.local?.data).toBe(data);
  expect(source.local?.index).toBe(index);
  expect(source.local?.names).toBe(names);
  expect(source.url).not.toBe(searchSources(before, genome.name)[1].url);

  const reopened = JSON.parse(JSON.stringify({ tracks: after }));
  const restored = restoreTracks(reopened, saved);
  expect(restored[0].fileObj).toBe(before[0].fileObj);
  expect(restored[1]).toBe(reopened.tracks[1]);
  const updated = trackGroups({ tracks: after } as BrowserSession);
  expect(restoreTracks(reopened, updated)[1].fileObj).toBe(data);
});
