import { describe, expect, it } from "vitest";
import { remoteTrackSearch } from "./remoteTrackSearch";

const file = { type: "bigGenePred", url: "https://data.example/genes.bb" };
const ix = "https://index.example/genes.ix";
const ixx = "http://localhost:8080/search.ixx?token=separate";

describe("remote bigGenePred search", () => {
  it("displays the track without search and derives only a simple .ixx companion", () => {
    expect(remoteTrackSearch(file)).toMatchObject({ valid: true, refBed: null, options: {} });
    const result = remoteTrackSearch({ ...file, searchTrix: " " + ix + " " });
    expect(result.valid).toBe(true);
    expect(result.trix?.suggested).toBe(ix + "x");
    expect(result.options).toEqual({ searchTrix: ix, searchTrixIndex: ix + "x" });
  });

  it("requires explicit companion URLs for signed, fragmented or nonstandard paths", () => {
    for (const searchTrix of [ix + "?token=private", ix + "#part", ix + "?q=custom.ix", ix + ".gz", "https://example.ix"]) {
      const state = { ...file, searchTrix };
      expect(remoteTrackSearch(state)).toMatchObject({ valid: false, trix: { suggested: "" } });
      expect(remoteTrackSearch({ ...state, searchTrixIndex: ixx })).toMatchObject({
        valid: true, options: { searchTrix, searchTrixIndex: ixx },
      });
    }
    expect(remoteTrackSearch({ ...file, searchTrixIndex: ixx }).valid).toBe(false);
  });

  it("honors, overrides or clears options JSON without mutating it", () => {
    const options = { color: "navy", searchTrix: ix, searchTrixIndex: ixx };
    const state = { ...file, type: "biggenepred", options };
    expect(remoteTrackSearch(state)).toMatchObject({ valid: true, trix: { value: ix, indexValue: ixx }, options });
    expect(remoteTrackSearch({ ...state, searchTrixIndex: "" }).options.searchTrixIndex).toBe(ix + "x");
    const replacement = "https://other.example/updated.ix";
    expect(remoteTrackSearch({ ...state, searchTrix: replacement }).options.searchTrixIndex)
      .toBe(replacement + "x");
    expect(remoteTrackSearch({ ...state, searchTrix: "" }).valid).toBe(true);
    expect(remoteTrackSearch({ ...state, searchTrix: "" }).options).toEqual({ color: "navy" });
    expect(options).toEqual({ color: "navy", searchTrix: ix, searchTrixIndex: ixx });
  });

  it("keeps Trix and refBed fields separate when switching types", () => {
    const searchIndex = "https://example.com/genes.names.tsv.gz";
    const state = { ...file, options: { searchIndex, searchTrix: ix, color: "blue" } };
    expect(remoteTrackSearch(state).options).toEqual({ searchTrix: ix, searchTrixIndex: ix + "x", color: "blue" });
    expect(remoteTrackSearch({ ...state, type: "refBed" }).options).toEqual({ searchIndex, color: "blue" });
    expect(remoteTrackSearch({ ...file, type: "bigBed", options: { searchTrix: ix, searchTrixIndex: ixx } }).options)
      .toEqual({});
  });

  it("rejects local paths, credentials and non-web URLs in every field", () => {
    for (const invalid of ["./genes.bb", "https://a:b@host/genes", "ftp://host/file", "file:///abc", "http:bad"]) {
      expect(remoteTrackSearch({ ...file, url: invalid }).valid).toBe(false);
      expect(remoteTrackSearch({ ...file, searchTrix: invalid, searchTrixIndex: ixx }).valid).toBe(false);
      expect(remoteTrackSearch({ ...file, searchTrix: ix, searchTrixIndex: invalid }).valid).toBe(false);
    }
    expect(remoteTrackSearch({ ...file, options: { searchTrix: true } }).valid).toBe(false);
  });
});
