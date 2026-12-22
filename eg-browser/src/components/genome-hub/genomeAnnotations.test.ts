import { expect, it } from "vitest";
import { geneSearchTabs } from "wuepgg3-track/src/geneSearch/sources";
import { validateGenomeData } from "wuepgg3-track/src/genome-hub/genome-schema";
import { annotationChanges, geneRows, newGene } from "./genomeAnnotations";

const url = "https://data.example.org/a.refbed.gz";
const release = "https://data.example.org/v2.refbed.gz";
const ruler = { type: "ruler", name: "Ruler" };
const other = { type: "bigwig", name: "Coverage", url: "https://data.example.org/a.bw" };
const track = {
  type: "refBed", name: "track-001", label: "Demo", url, indexUrl: url + ".tbi",
  options: { searchIndex: url + ".names.tsv.gz", color: "#fff" }, metadata: { source: "lab" },
};
const base = {
  id: "demo", name: "demo", chromosomes: [{ name: "ctg", length: 10 }], defaultRegion: "ctg:1-10",
  annotationTracks: { Ruler: [ruler], Genes: [other, track] },
  defaultTracks: [ruler, { ...track, options: { ...track.options, label: "Demo", height: 30 } }, other],
};

it("updates a GenomeHub track and its matching default in place, preserving all other settings", () => {
  const rows = geneRows(base)!;
  expect(annotationChanges(base, rows, rows)).toEqual({ dirty: false });
  expect(rows[0]).toMatchObject({ label: "Demo", indexUrl: "", searchIndex: "", open: true });
  const result = annotationChanges(base, rows, [{ ...rows[0], url: release, label: "Updated" }]);
  expect(result.error).toBeUndefined();
  const changed = { ...track, label: "Updated", url: release, indexUrl: release + ".tbi",
    options: { ...track.options, searchIndex: release + ".names.tsv.gz" } };
  expect(result.annotationTracks).toEqual({ Ruler: [ruler], Genes: [other, changed] });
  expect(result.defaultTracks).toEqual([ruler, { ...changed, options: { ...changed.options, label: "Updated", height: 30 } }, other]);
  expect(base.annotationTracks.Genes[1].url).toBe(url);
  expect(base.defaultTracks[1]).toMatchObject({ options: { label: "Demo" } });
  expect(geneSearchTabs(result.annotationTracks, result.defaultTracks!, base.id)).toMatchObject([
    { label: "Updated", source: { url: release, namesUrl: release + ".names.tsv.gz" } },
  ]);
});

it("adds a searchable track with custom indexes without requiring it to open by default", () => {
  const assembly = { ...base, annotationTracks: undefined, defaultTracks: undefined };
  const searchIndex = url + ".names.gz", indexUrl = url + ".csi";
  const row = { ...newGene(), url, label: "Demo", open: false, indexUrl, searchIndex };
  const result = annotationChanges(assembly, [], [row]);
  expect(validateGenomeData({ ...assembly, annotationTracks: result.annotationTracks }).valid).toBe(true);
  expect(result.defaultTracks).toEqual([]);
  expect(geneSearchTabs(result.annotationTracks, [], base.id)).toEqual([
    { label: "Demo", source: { url, indexUrl, namesUrl: searchIndex, label: "Demo" } },
  ]);
  const next = { ...assembly, ...result };
  const rows = geneRows(next)!;
  expect(rows[0]).toMatchObject(row);
  const display = annotationChanges(next, rows, [{ ...rows[0], searchable: false, open: true }]);
  expect(display.defaultTracks).toEqual(display.annotationTracks.Genes);
  expect(geneSearchTabs(display.annotationTracks, display.defaultTracks!, base.id)).toEqual([]);
});

it("removes only the matching default and can also keep a track in the menu", () => {
  const rows = geneRows(base)!;
  const menu = annotationChanges(base, rows, [{ ...rows[0], open: false }]);
  expect(menu.defaultTracks).toEqual([ruler, other]);
  expect(menu.annotationTracks.Genes).toEqual(base.annotationTracks.Genes);
  const removed = annotationChanges(base, rows, [{ ...rows[0], removed: true }]);
  expect(removed.defaultTracks).toEqual([ruler, other]);
  expect(removed.annotationTracks.Genes).toEqual([other]);
});

it("keeps repeated labels selectable and undo restores an unchanged definition", () => {
  const rows = geneRows(base)!;
  expect(annotationChanges(base, rows, [{ ...rows[0], removed: false }])).toEqual({ dirty: false });
  expect(annotationChanges(base, rows, [...rows, { ...newGene(), removed: true }])).toEqual({ dirty: false });
  const result = annotationChanges(base, rows, [...rows, { ...newGene(), url: release, label: "track-001" }]);
  expect(result.annotationTracks.Genes[2]).toMatchObject({ name: "track-001 (2)", label: "track-001" });
});

it("leaves ambiguous, local and private entries alone and blocks duplicate files", () => {
  const hidden = [{ ...track, fileObj: "local", url: release }, { ...track, url: url + "?sig=token" }];
  const assembly = { ...base, annotationTracks: { Genes: [track, ...hidden] }, defaultTracks: [track, track] };
  expect(geneRows(assembly)).toEqual([]);
  expect(geneRows({ ...base, annotationTracks: { Genes: [[track]] } })).toBeUndefined();
  const row = { ...newGene(), label: "New", url };
  expect(annotationChanges(assembly, [], [row]).error).toMatch(/already/);
  const result = annotationChanges(assembly, [], [{ ...row, url: url + ".new" }]);
  expect(result.annotationTracks.Genes.slice(0, 3)).toEqual(assembly.annotationTracks.Genes);
  expect(result.defaultTracks?.slice(0, 2)).toEqual(assembly.defaultTracks);
});

it.each([
  { label: " " }, { url: "https://user:secret@host.example.org/path" },
  { url: "http://example.org/data" }, { indexUrl: url + "?key=secret" },
  { searchIndex: "https://localhost/index" }, { searchIndex: release + ".tbi" },
  { indexUrl: release }, { searchIndex: release }, { url: release + ".tbi" },
])("rejects invalid or conflicting URLs and missing labels %o", change => {
  const rows = geneRows(base)!;
  const result = annotationChanges(base, rows, [{ ...rows[0], url: release, ...change }]);
  expect(result.error).toBeTruthy();
  expect(JSON.stringify(result)).not.toContain("secret");
  expect(result.annotationTracks).toBeUndefined();
});
