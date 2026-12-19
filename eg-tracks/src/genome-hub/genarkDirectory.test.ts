import { expect, it } from "vitest";
import { isGenArkId } from "./genark.mjs";
import { parseGenArkDirectory, searchGenArk } from "./genarkDirectory";

const old = "GCA_123456789.1";
const latest = "GCA_123456789.10";
const fish = "GCF_222222222.2";
const rows = [
  [old, "CanFamA", "Canis lupus", "Wolf (1999 genbank)", "9612", "mammals(L)"],
  [fish, "FishA", "Danio rerio", "Zebrafish", "7955", "fish"],
  [latest, "CanFamB", "Canis lupus", "Wolf (2024)", "9612", "mammals", "future column"],
].map(row => row.join("\t"));
const directory = parseGenArkDirectory(["# header", "", ...rows].join("\r\n"));

it("accepts only complete versioned GenArk accessions", () => {
  for (const id of [old, latest, fish]) expect(isGenArkId(id)).toBe(true);
  for (const invalid of [null, [fish], "GCA_12345678.1", "GCA_1234567890.1", "GCA_123456789",
    "GCA_123456789.0", "GCA_123456789.01", "GCA_123456789.1234567890", "GCB_123456789.1",
    old.toLowerCase(), "../" + old, old + "/hub.txt", old + "?x", old + "\n"]) {
    expect(isGenArkId(invalid)).toBe(false);
  }
});

it("retains the full common name, reads legacy clades and ignores extra columns", () => {
  expect(directory.size).toBe(3);
  expect(directory.get(old)).toEqual({
    id: old, assembly: "CanFamA", scientificName: "Canis lupus",
    name: "Wolf (1999 genbank)", clade: "mammals", legacy: true,
  });
  expect(directory.get(latest)).toMatchObject({ clade: "mammals", legacy: false });
});

it("skips invalid rows and keeps the first valid record for each accession", () => {
  const parsed = parseGenArkDirectory([
    rows[0], rows[0].replace("Wolf", "Duplicate"), rows[1].replace(fish, "invalid"),
    rows[1].replace("Zebrafish", " "), rows[1].replace("7955", "NaN"),
    rows[1].replace("\tfish", "\tfish(unknown)"), latest,
  ].join("\n"));
  expect([...parsed.values()]).toEqual([directory.get(old)]);
  for (const text of ["", "# comments only", "bad row", " <html>\n" + rows[0] + "\n</html>"]) {
    expect(() => parseGenArkDirectory(text)).toThrow(/GenArk/);
  }
});

it("searches all four labels, prioritizing current assemblies except for an exact accession", () => {
  const ids = (query: string, clade = "") => searchGenArk(directory, query, clade).map(row => row.id);
  expect(ids("")).toEqual([fish, latest, old]);
  for (const term of [" wOLF ", "CANIS Lupus", "canfam", "gca_1234"]) {
    expect(ids(term)).toEqual([latest, old]);
  }
  expect(ids("genbank")).toEqual([old]);
  expect(ids(old.toLowerCase())).toEqual([old, latest]);
  expect(ids("", "mammals")).toEqual([latest, old]);
  expect(ids(old, "fish")).toEqual([]);
  expect(ids("danio", "fish")).toEqual([fish]);
});

it("puts the species ahead of other names containing the query", () => {
  const related = { ...directory.get(fish)!, name: "Spotted wolf fish" };
  const entries = new Map(directory).set(fish, related);
  expect(searchGenArk(entries, "wolf", "").map(row => row.id)).toEqual([latest, fish, old]);
});
