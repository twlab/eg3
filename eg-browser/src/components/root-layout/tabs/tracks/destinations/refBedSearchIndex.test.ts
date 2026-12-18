import { describe, expect, it } from "vitest";
import { refBedSearchIndex } from "./refBedSearchIndex";

const url = "https://host.example/v1/genes.refbed.gz";
const suggested = url + ".names.tsv.gz";

describe("remote refBed search index", () => {
  it("offers a default without enabling search and follows edits only after opt-in", () => {
    expect(refBedSearchIndex({ url })).toEqual({ suggested, value: "", valid: true, options: {} });
    const useDefault = { url, searchIndex: null, options: { color: "green" } };
    expect(refBedSearchIndex(useDefault).options).toEqual({ color: "green", searchIndex: suggested });
    expect(refBedSearchIndex({ ...useDefault, url: "host.example/v2/genes.gz" }).value)
      .toBe("https://host.example/v2/genes.gz.names.tsv.gz");
    expect(refBedSearchIndex({ ...useDefault, url: "" }).options).toEqual({ color: "green" });
  });

  it("does not transfer credentials, query parameters or fragments to a new resource", () => {
    expect(refBedSearchIndex({ url: url + "?token=private#part", searchIndex: null }).value)
      .toBe(suggested);
    expect(refBedSearchIndex({ url: "http://localhost:8080/a%20b.gz#frag" }).suggested)
      .toBe("http://localhost:8080/a%20b.gz.names.tsv.gz");
    for (const file of ["", "https://host.example/", "ftp://host.example/a", "https://user:pw@host.example/a"]) {
      expect(refBedSearchIndex({ url: file }).suggested).toBe("");
    }
  });

  it("honors custom signed URLs and clears the index independently of other options", () => {
    const custom = "https://other.example/search.gz?key=explicit";
    const options = { height: 20, searchIndex: custom };
    expect(refBedSearchIndex({ url, options }).value).toBe(custom);
    expect(refBedSearchIndex({ url, searchIndex: custom }).options.searchIndex).toBe(custom);
    expect(refBedSearchIndex({ url, searchIndex: "", options }).options).toEqual({ height: 20 });
    expect(options.searchIndex).toBe(custom);
    expect(refBedSearchIndex({ url, searchIndex: "file:///local" }).valid).toBe(false);
  });
});
