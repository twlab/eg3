import { expect, it } from "vitest";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import DisplayedRegionModel from "wuepgg3-track/src/models/DisplayedRegionModel";
import Feature from "wuepgg3-track/src/models/Feature";
import NavigationContext from "wuepgg3-track/src/models/NavigationContext";
import { chromosomePairs, selectContacts, visibleSegments, type Contact, type Locus } from "./interactionData";

const locus = (chr: string, start: number, end: number) => ({ chr, start, end });
const contact = (locus1: Locus, locus2: Locus, score = 1) => ({ locus1, locus2, score });
const one = locus("chr1", 10, 20);
const two = locus("chr2", 30, 40);
const ten = locus("chr10", 100, 110);

it("maps the current pixel window within a preloaded track and clamps at its ends", () => {
  const feature = new Feature("chr1", new ChromosomeInterval("chr1", 0, 1000));
  const region = new DisplayedRegionModel(new NavigationContext("test", [feature]), 100, 700);
  expect(visibleSegments(region, 300, { start: 100, end: 200 })).toEqual([locus("chr1", 300, 500)]);
  expect(visibleSegments(region, 300, { start: 175, end: 275 })).toEqual([locus("chr1", 450, 650)]);
  expect(visibleSegments(region, 300, { start: -4, end: 303 })).toEqual([locus("chr1", 100, 700)]);
  expect(visibleSegments(region, 300, { start: 300, end: 310 })).toEqual([]);
  expect(visibleSegments(region, 0, { start: 0, end: 20 })).toEqual([]);
  expect(region.getContextCoordinates()).toMatchObject({ start: 100, end: 700 });
});

it("preserves repeated loci and reverse display order, excluding navigation gaps", () => {
  const region = new DisplayedRegionModel(new NavigationContext("set", [
    new Feature("first", new ChromosomeInterval("chr2", 30, 40), "-"),
    NavigationContext.makeGap(5),
    new Feature("second", new ChromosomeInterval("chr1", 10, 20), "+"),
    new Feature("third", new ChromosomeInterval("chr2", 30, 40), "+"),
  ]));
  expect(visibleSegments(region, 70, { start: 6, end: 58 })).toEqual([
    { ...locus("chr2", 30, 37), reverse: true }, one, locus("chr2", 30, 34),
  ]);
  expect(visibleSegments(region, 70, { start: 20, end: 30 })).toEqual([]);
});

it("tests half-open overlaps without counting repeated or overlapping segments twice", () => {
  const spans = Object.freeze([two, Object.freeze(locus("chr1", 50, 90)), one, one, locus("chr1", 12, 16)]);
  const both = contact(locus("chr1", 9, 11), locus("chr2", 39, 42), -5);
  const oneEnd = contact(locus("chr1", 20, 50), two);
  const outside = contact(locus("chr1", 1, 10), locus("chr2", 40, 50));
  const external = contact(ten, locus("chr1", 48, 51));
  const records = Object.freeze([both, oneEnd, outside, external]);
  expect(selectContacts(records, "hic", spans, "both")).toEqual([both]);
  expect(selectContacts(records, "hic", spans, "either")).toEqual([both, oneEnd, external]);
  expect(selectContacts(records, "hic", spans, "chromosomes")).toEqual([both, oneEnd, outside]);
  expect(selectContacts(records, "hic", [], "all")).toEqual(records);
  expect(selectContacts(records, "hic", [], "both")).toEqual([]);
});

it("pairs only matching reciprocal longrange rows and leaves input untouched", () => {
  const a = Object.freeze(contact(one, two, -3));
  const b = Object.freeze(contact(two, one, -3));
  const other = contact(two, one, 3);
  const self = contact(one, one, 0);
  const records = Object.freeze([a, other, a, b, self, b, self, b]);
  const selected = selectContacts(records, "longrange", [one, two], "both");
  expect(selected).toEqual([a, other, a, self, b]);
  expect(selected[0]).toBe(a);
  expect(selectContacts([b, a], "longrange", [one], "either")).toEqual([b]);
  for (const type of ["hic", "biginteract"]) {
    expect(selectContacts(records, type, [one, two], "both")).toEqual(records);
  }
});

it("ignores malformed anchors and scores even when selecting the whole overview", () => {
  const valid = contact(locus("chr1", 0, 1), two, 0);
  const records = [
    null, {}, { locus1: one, score: 1 }, contact(one, two, NaN), contact(one, two, Infinity),
    contact(locus("", 1, 2), two), contact(one, locus("chr2", -1, 5)), contact(one, locus("chr1", 4, 4)),
    contact(locus("chr1", 1.5, 3), two), valid,
  ] as Contact[];
  expect(selectContacts(records, "hic", [], "all")).toEqual([valid]);
});

it("counts diagonal contacts once and adds signed scores by naturally ordered chromosome pair", () => {
  const contacts = Object.freeze([
    contact(ten, two, -2), contact(ten, ten, 4), contact(one, ten, 0),
    contact(two, ten, 1.5), contact(two, one, 1),
  ]);
  expect(chromosomePairs(contacts)).toEqual([
    { a: "chr1", b: "chr2", count: 1, score: 1 },
    { a: "chr1", b: "chr10", count: 1, score: 0 },
    { a: "chr2", b: "chr10", count: 2, score: -0.5 },
    { a: "chr10", b: "chr10", count: 1, score: 4 },
  ]);
  expect(chromosomePairs([])).toEqual([]);
});

it("pairs reciprocal colored rows only when the name, color and score match", () => {
  const a = { ...contact(one, two, -4), name: "Loop A", color: "teal" };
  const back = { ...a, locus1: two, locus2: one };
  const b = { ...back, name: "Loop B" };
  const c = { ...back, color: "orange" };
  const records = selectContacts([a, b, c, back], "longrangecolor", [one, two], "both");
  expect(records).toEqual([a, b, c]);
  expect(chromosomePairs(records)).toEqual([{ a: "chr1", b: "chr2", count: 3, score: -12 }]);
});
