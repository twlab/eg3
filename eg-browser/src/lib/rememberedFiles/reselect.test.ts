import { expect, it } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import { localHubTracks, ONE_TRACK_FILE_LIST } from "../localHub";
import { expectedTrackFiles, isAnnotationSelection, reselectTrackFiles } from "./reselect";

const file = (name: string) => new File(["content"], name);
function reload(type: string, ...names: string[]): ITrackModel {
  const [track] = localHubTracks([{ type, filename: names[0], name: "Sample" }], names.map(file)).tracks;
  return JSON.parse(JSON.stringify(track));
}

it("orders the refBed data, coordinate index and name index even after renaming the set", () => {
  const track = reload("refBed", "old.gz", "old.gz.tbi", "old.gz.names.tsv.gz");
  const data = file("new.refbed.gz");
  const index = file(data.name + ".tbi");
  const names = file(data.name + ".names.tsv.gz");
  const selected = [names, index, data];
  expect(expectedTrackFiles(track)).toContain(".names.tsv.gz");
  const ordered = reselectTrackFiles(track, selected);
  [data, index, names].forEach((file, i) => expect(ordered[i]).toBe(file));
  expect(selected[0]).toBe(names);
  expect(() => reselectTrackFiles(track, [data, index])).toThrow(/names\.tsv\.gz/);
  for (const other of [file("other.gz.names.tsv.gz"), index, file("extra.gz")]) {
    expect(() => reselectTrackFiles(track, [data, index, other])).toThrow(/full data filename/);
  }
});

it("offers an original GTF or GFF3 only for a disconnected searchable refBed", () => {
  const track = reload("refBed", "old.gz", "old.gz.tbi", "old.gz.names.tsv.gz");
  expect(expectedTrackFiles(track)).toContain("GTF or GFF3");
  for (const name of ["genes.gtf", "genes.GFF3", "genes.gff", "v1.gtf.gz", "v1.GFF3.GZ"]) {
    expect(isAnnotationSelection(track, [file(name)])).toBe(true);
  }
  for (const files of [[], [file("data.gz")], [file("genes.gtf.gz.tbi")], [file("genes.gtf"), file("genes.gff3")]]) {
    expect(isAnnotationSelection(track, files)).toBe(false);
  }
  expect(isAnnotationSelection({ ...track, type: "vcf" }, [file("genes.gtf")])).toBe(false);
  expect(isAnnotationSelection(reload("refBed", "old.gz", "old.gz.tbi"), [file("genes.gtf")])).toBe(false);
});

it.each(["refBed", "vcf", "bedGraph"])("keeps a two-file %s track paired with exactly its own index", type => {
  const track = reload(type, "sample.gz", "sample.gz.tbi");
  const data = file("sample.tbi.v2.bgz");
  const index = file(data.name + ".tbi");
  expect(expectedTrackFiles(track)).toContain(".tbi");
  expect(expectedTrackFiles(track)).not.toContain("names");
  expect(reselectTrackFiles(track, [index, data])[0]).toBe(data);
  expect(() => reselectTrackFiles(track, [data, file("sample.gz.tbi")])).toThrow(/filename/);
  expect(() => reselectTrackFiles(track, [data, index, file(data.name + ".names.tsv.gz")])).toThrow(/\.tbi/);
  expect(() => reselectTrackFiles(track, [file("sample.bam"), file("sample.bam.tbi")])).toThrow(/\.gz/);
});

it("requires .bam.bai appended to the complete BAM filename", () => {
  const track = reload("BAM", "old.bam", "old.bam.bai");
  const data = file("reads.bam");
  const index = file("reads.bam.bai");
  expect(expectedTrackFiles(track)).toContain(".bai");
  expect(reselectTrackFiles(track, [index, data])[1]).toBe(index);
  for (const wrong of ["reads.bai", "reads.bam.tbi", "old.bam.bai"]) {
    expect(() => reselectTrackFiles(track, [data, file(wrong)])).toThrow(/\.bai/);
  }
});

it.each(ONE_TRACK_FILE_LIST)("checks single-file %s formats without requiring a sidecar", type => {
  const suffix = type === "bigwig" || type === "dynseq" ? "bigWig" : ["hic", "g3d"].includes(type) ? type : "bb";
  const data = file("signal." + suffix);
  const track = reload(type, data.name);
  expect(reselectTrackFiles(track, [data])[0]).toBe(data);
  expect(() => reselectTrackFiles(track, [file("reads.bam")])).toThrow(expectedTrackFiles(track));
  expect(() => reselectTrackFiles(track, [data, data])).toThrow(expectedTrackFiles(track));
});

it("reopens fileObj-only text tracks and rejects indexes as data", () => {
  const track = { ...reload("refBed", "data.gz", "data.gz.tbi"), files: undefined, isText: true };
  const text = file("genes.refbed");
  expect(expectedTrackFiles(track)).toContain("text");
  expect(reselectTrackFiles(track, [text])[0]).toBe(text);
  for (const name of ["data.gz.tbi", "data.gz.names.tsv.gz", "reads.bam.bai", "signal.bw"]) {
    expect(() => reselectTrackFiles(track, [file(name)])).toThrow(/text/);
  }
});
