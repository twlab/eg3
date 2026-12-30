import { expect, it } from "vitest";
import type { NativeProfile } from "./nativeProfile";
import { profileTSV, projectProfile, referenceDNA, type ProfileMap } from "./profileProjection";
import { baseSite, type SequenceRow } from "./sequence";

const view = (ref: string) => ({ start: 100, end: 100 + ref.length });

function row(ref: string, dna: string, reverse = false): SequenceRow {
  const span = view(ref);
  const range = { start: 500, end: 500 + dna.length };
  return {
    lane: { range, label: "HG00438#1", color: 1, blocks: [{ ...span, reverse }], changes: [] },
    runs: [{ ...span, sequence: dna, first: reverse ? range.end - 1 : range.start, reverse }],
    extra: new Map(),
  };
}

it.each([false, true])("uses the native forward C on either traversal (reverse %s)", reverse => {
  const ref = "CGTCACG";
  const map = projectProfile(ref, row(ref, "CGTCGCA", reverse), view(ref))!;
  expect(map.reverse).toBe(reverse);
  expect(map.ribbons).toEqual([{ start: 0, end: 7, left: 0, right: 7 }]);
  expect(map.sites).toEqual([
    { ref: 100, site: baseSite(100), c: reverse ? 505 : 500, kind: "shared" },
    { ref: 103, site: baseSite(104), c: reverse ? 502 : 503, kind: "gain" },
    { ref: 105, site: baseSite(106), c: undefined, kind: "loss" },
  ]);
});

it("clips reference and native context to the requested window", () => {
  const ref = "ACGA";
  const donor = row(ref, ref, true);
  donor.runs = [{ start: 98, end: 106, sequence: "CGACGACG", first: 505, reverse: true }];
  const dna = referenceDNA(donor, view(ref));
  expect(dna).toBe(ref);
  expect(projectProfile(ref, donor, view(ref))?.sites).toEqual([
    { ref: 101, site: baseSite(101), c: 501, kind: "shared" },
  ]);
});

it("shows inserted CpGs only on the donor and resumes mapping after the insertion", () => {
  const ref = "AACG";
  const donor = row(ref, "AACGCG");
  donor.runs = [
    { start: 100, end: 102, first: 500, reverse: false, sequence: "AA" },
    { start: 102, end: 104, first: 504, reverse: false, sequence: "CG" },
  ];
  donor.extra.set(102, { start: 102, end: 102, first: 502, reverse: false, sequence: "CG", kind: "insertion" });
  const map = projectProfile(ref, donor, view(ref))!;
  expect(map.sites).toEqual([
    { c: 502, kind: "native" },
    { ref: 102, site: baseSite(102), c: 504, kind: "shared" },
  ]);
  expect(map.ribbons).toEqual([
    { start: 0, end: 2, left: 0, right: 2 },
    { start: 2, end: 4, left: 4, right: 6 },
  ]);
});

it("breaks ribbons across a deletion and does not project the newly joined CG to a reference pair", () => {
  const ref = "CATGCG";
  const donor = row(ref, "CGCG", true);
  donor.runs = [
    { start: 100, end: 101, first: 503, reverse: true, sequence: "C" },
    { start: 101, end: 103, reverse: true, sequence: "", kind: "deletion" },
    { start: 103, end: 106, first: 502, reverse: true, sequence: "GCG" },
  ];
  const map = projectProfile(ref, donor, view(ref))!;
  expect(map.sites).toEqual([
    { c: 502, kind: "native" },
    { ref: 104, site: baseSite(104), c: 500, kind: "shared" },
  ]);
  expect(map.ribbons).toEqual([
    { start: 0, end: 1, left: 0, right: 1 },
    { start: 3, end: 6, left: 1, right: 4 },
  ]);
});

it("does not infer a gain, loss or an interior base alignment through unknown or unequal sequence", () => {
  const ref = "NGCGCG";
  expect(projectProfile(ref, row(ref, "CGCNGG"), view(ref))?.sites).toEqual([
    { c: 500, kind: "native" },
    { ref: 104, site: baseSite(104), c: undefined, kind: "loss" },
  ]);
  const replacement = row("AGT", "TCGA");
  replacement.runs[0].kind = "replacement";
  expect(projectProfile("AGT", replacement, view("AGT"))).toMatchObject({
    sites: [{ c: 501, kind: "native" }], ribbons: [],
  });
});

it("refuses incomplete, discontinuous, mixed-strand and oversized native intervals", () => {
  const ref = "CG";
  const project = (donor: SequenceRow) => projectProfile(ref, donor, view(ref));
  for (const invalid of [{ partial: true }, { range: { start: 500, end: 150501 } }, { blocks: [] },
    { range: { start: 501, end: 500 } }, { range: { start: 500, end: 502.5 } }]) {
    const donor = row(ref, ref);
    Object.assign(donor.lane, invalid);
    expect(project(donor)).toBeUndefined();
  }
  for (const invalid of [{ first: 501 }, { first: undefined }, { reverse: true }, { sequence: "C" }]) {
    const donor = row(ref, ref);
    Object.assign(donor.runs[0], invalid);
    expect(project(donor)).toBeUndefined();
  }
});

it("exports one-based coordinates and distinguishes zero, absent sequence, missing scores and unavailable sources", () => {
  const map: ProfileMap = {
    range: { start: 500, end: 510 }, reverse: true, ribbons: [],
    sites: [{ ref: 100, c: 508, kind: "shared" }, { ref: 102, kind: "loss" },
      { ref: 104, c: 504, kind: "gain" }, { c: 500, kind: "native" }],
  };
  const url = "https://example.org/methylation.bw";
  const profile: NativeProfile = {
    ont: { status: "ok", url, records: [{ c: 508, value: 0 }, { c: 500, value: 100 }] },
    genes: { status: "unavailable", url: "", records: [] },
  };
  const lines = () => profileTSV([{ label: "HG00438#1", contig: "CM089172.1", map, profile }], "chr6", "sha")
    .split("\n").slice(1, -1).map(line => line.split("\t"));
  expect(lines().map(fields => [fields[2], ...fields.slice(5)])).toEqual([
    ["101", "509", "-", "shared", "0", "measured", url],
    ["103", "", "-", "loss", "", "no CpG", ""],
    ["105", "505", "-", "gain", "", "no data", url],
    ["", "501", "-", "native", "100", "measured", url],
  ]);
  for (const status of ["unavailable", "error"] as const) {
    profile.ont = { status, url, records: [] };
    expect(lines().map(fields => fields[9])).toEqual([status, "no CpG", status, status]);
  }
});
