import { expect, it } from "vitest";
import { FourDnFeature } from "../FourDnFeature";

const locus = { chr: "chr11", start: 37358350, end: 38186645 };
const legacy = {
  imageId: "",
  omerolink: "https://omero.hms.harvard.edu/pathviewer/vanilla-viewer/1041262/",
  details: {
    accession: "4DNFIXXZFENZ",
    dataset: "FISH for DNA SPRITE",
    biosource_name: "F1 2-1 mESC line",
    experiment_type: "DNA FISH",
    condition: "Chr11 control",
    replicate_info: "Biorep 1, Techrep 1",
    lab_name: "Mitchell Guttman, CALTECH",
  },
};

function read(...images: unknown[]) {
  return FourDnFeature.fromBed({ ...locus, 3: JSON.stringify(images) });
}

it("recovers the missing mm10 image ID and builds current provider links", () => {
  const feature = read(legacy)!;
  expect(feature.getLocus()).toMatchObject(locus);
  expect(feature.images).toEqual([{
    accession: "4DNFIXXZFENZ",
    imageId: "1041262",
    dataset: "FISH for DNA SPRITE",
    biosource: "F1 2-1 mESC line",
    assay: "DNA FISH",
    condition: "Chr11 control",
    replicate: "Biorep 1, Techrep 1",
    lab: "Mitchell Guttman, CALTECH",
    fileUrl: "https://data.4dnucleome.org/files-microscopy/4DNFIXXZFENZ/",
    viewerUrl: "https://omero.hms.harvard.edu/pathviewer/viewer/untiled/1041262/",
  }]);
});

it("deduplicates by accession in input order and prefers explicit image IDs", () => {
  const first = { ...legacy, imageId: "478521" };
  const second = { imageId: 478521, details: { accession: "4DNFIOKBYAQN" } };
  const images = read(null, first, [], second, first, {})!.images;
  expect(images.map(item => [item.accession, item.imageId])).toEqual([
    ["4DNFIXXZFENZ", "478521"], ["4DNFIOKBYAQN", "478521"],
  ]);
});

it("keeps independent valid links and ignores untrusted URLs and malformed metadata", () => {
  const images = read(
    { ...legacy, omerolink: "https://omero.hms.harvard.edu.example.org/pathviewer/vanilla-viewer/3" },
    { imageId: "5", details: { accession: "4DNFIOKBYAQN/..", dataset: {}, id: "javascript:bad" } },
    { imageId: "5/..", details: null },
    { imageId: ["12"] },
  )!.images;
  expect(images).toHaveLength(2);
  const [file, viewer] = images;
  expect(file.imageId).toBe("");
  expect(file.viewerUrl).toBeUndefined();
  expect(viewer).toMatchObject({ accession: "", dataset: "", imageId: "5" });
  expect(viewer.fileUrl).toBeUndefined();
});

it("skips invalid loci, broken JSON and lists without usable identifiers", () => {
  for (const field of ["[", "null", "{}", "[]", '[{"imageId":"../42"}]']) {
    expect(FourDnFeature.fromBed({ ...locus, 3: field })).toBeNull();
  }
  for (const bad of [{ chr: "" }, { start: -1 }, { end: locus.start }, { end: NaN }]) {
    expect(FourDnFeature.fromBed({ ...locus, ...bad, 3: JSON.stringify([legacy]) })).toBeNull();
  }
});
