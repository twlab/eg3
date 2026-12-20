import { expect, it } from "vitest";
import { SegmentFeature } from "../SegmentFeature";

const span = { chr: "panel.1", start: 0, end: 1 };

it.each(["pairwise", "snv"] as const)("reads %s labels at the first colon", type => {
  const row = Object.freeze({ ...span, 3: " insertion : sample:two ", n: 4 });
  const feature = SegmentFeature.fromBed(row, type)!;
  expect(feature.getLocus()).toMatchObject(span);
  expect(feature).toMatchObject({ category: "insertion", segmentValue: "sample:two", details: [] });
  expect(feature.getColor()).toBe("blue");
  expect(feature.getColor({ insertion: "orange" })).toBe("orange");
});

it("keeps signed text out of the numerical placement path", () => {
  const feature = SegmentFeature.fromBed({ ...span, 3: "offset: -1" }, "pairwise")!;
  expect(feature.segmentValue).toBe("-1");
  expect(feature.value).toBeNull();
});

it("uses the original palette with partial per-value overrides", () => {
  const feature = SegmentFeature.fromBed({ ...span, 3: "mismatch: A" }, "snv")!;
  expect(feature.getColor()).toBe("#89c738");
  expect(feature.getColor({ mismatch: { A: "#123456" } })).toBe("#123456");
  expect(feature.getColor({ mismatch: { B: "red" } })).toBe("#89c738");
  expect(feature.getColor({ mismatch: { A: "url(#paint)" } })).toBe("#89c738");
  expect(SegmentFeature.fromBed({ ...span, 3: "deletion: item" }, "pairwise")!.getColor())
    .toBe("#bc8f8f");
});

it("keeps snv2 categories and tooltip fields independent of BED score and strand", () => {
  const row = { ...span, 3: "Group: A", 4: "", 5: "-", 6: "text | text", 7: " ", n: 8 };
  const feature = SegmentFeature.fromBed(row, "snv2")!;
  expect(feature).toMatchObject({
    category: "Group: A", segmentValue: "", details: ["-", "text | text"], strand: "",
  });
  expect(feature.getColor()).toBe("blue");
  expect(feature.getColor({ "Group: A": "teal" })).toBe("teal");
  const basic = SegmentFeature.fromBed({ ...span, 3: "silent" }, "snv2")!;
  expect(basic.details).toEqual([]);
  expect(basic.getColor({ other: "red" })).toBe("DimGrey");
});

it("ignores inherited palette entries and safely displays unknown labels", () => {
  const custom = Object.create({ example: "red" });
  for (const label of ["example", "constructor", "__proto__"]) {
    expect(SegmentFeature.fromBed({ ...span, 3: label }, "snv2")!.getColor(custom)).toBe("blue");
  }
  const feature = SegmentFeature.fromBed({ ...span, 3: "mismatch: constructor" }, "snv")!;
  expect(feature.getColor()).toBe("blue");
});

it("skips malformed fields or coordinates without discarding other rows", () => {
  for (const row of [
    span,
    { ...span, 3: " " },
    { ...span, 3: "item: value", start: -1 },
    { ...span, 3: "item: value", start: 1 },
    { ...span, 3: "item: value", end: NaN },
    { ...span, 3: "item: value", chr: "" },
  ]) {
    expect(SegmentFeature.fromBed(row, "snv2")).toBeNull();
    expect(SegmentFeature.fromBed(row, "pairwise")).toBeNull();
  }
  for (const field of ["item", "item: ", ": value"]) {
    expect(SegmentFeature.fromBed({ ...span, 3: field }, "snv")).toBeNull();
  }
});
