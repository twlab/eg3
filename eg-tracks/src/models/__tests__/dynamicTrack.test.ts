import { expect, it } from "vitest";
import TrackModel from "../TrackModel";
import { createComposite, dynamicType } from "../dynamicTrack";

const row = (type: string, id: number, genome = "") => new TrackModel({
  id, name: "sample " + id, type, url: "https://example.org/" + id,
  metadata: { genome }, isSelected: true,
});

it("uses row order and updated labels and colors without copying transient menu state", () => {
  const first = row("bigWig", 9);
  const last = row("bedGraph", 2, "hg38");
  first.options = { label: "Early", color: "#21679e" };
  last.options = { color: "#cf5140" };
  last.indexUrl = "https://example.org/late.tbi";
  const menu = [last, first].map(t => t.cloneAndSetOption("trackManagerRef", () => {}));
  const track = createComposite([first, row("bed", 3), last], menu, "hg38", "dynamic", "series")!;
  expect(track.options).toMatchObject({
    steps: 2, dynamicLabels: ["Early", "sample 2"], useDynamicColors: true,
    dynamicColors: ["#21679e", "#cf5140"],
  });
  expect(track.tracks?.map(t => t.id)).toEqual(["seriessubtrack0", "seriessubtrack1"]);
  expect(track.tracks?.map(t => t.label)).toEqual(["Early", "sample 2"]);
  expect(track.tracks?.[1].indexUrl).toBe(last.indexUrl);
  expect(track.tracks?.every(t => !t.isSelected)).toBe(true);
  expect(structuredClone(track).tracks?.[0].options).not.toHaveProperty("trackManagerRef");
  first.options.label = "Renamed";
  expect(track.tracks?.[0].options?.label).toBe("Early");
  expect([first.id, last.id, first.isSelected, last.isSelected]).toEqual([9, 2, true, true]);
});

it("keeps local data and query assembly, and never shifts a partial palette", () => {
  const a = row("bed", 1, "mm10");
  const b = row("bed", 2, "mm10");
  a.fileObj = new Blob(["chr1\t1\t25"]);
  a.url = "";
  a.isText = true;
  a.textConfig = { isFileHuge: false };
  b.options = { color: "red" };
  const track = createComposite([a, b], [a, b], "hg38", "dynamicbed", "peaks")!;
  expect(track.metadata.genome).toBe("mm10");
  expect(track.tracks?.[0].fileObj).toBe(a.fileObj);
  expect(track.tracks?.[0].textConfig).toEqual(a.textConfig);
  expect(track.options?.useDynamicColors).toBeFalsy();
  expect(track.options?.dynamicColors).toBeUndefined();
});

it("rejects stale selections, mixed assemblies and nested composites", () => {
  const rows = [row("hic", 1), row("hic", 2)];
  expect(createComposite(rows.slice(1), rows, "hg38", "dynamichic", "s")).toBeNull();
  expect(createComposite(rows, rows, "hg38", "dynamicbed", "s")).toBeNull();
  expect(dynamicType([rows[0], row("hic", 3, "mm10")], "hg38")).toBeNull();
  expect(dynamicType([row("dynamic", 1), row("dynamic", 2)], "hg38")).toBeNull();
});
