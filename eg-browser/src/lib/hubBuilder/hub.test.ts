import { describe, expect, it } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import DataHubParser from "wuepgg3-track/src/models/DataHubParser";
import { parseRemoteHub } from "wuepgg3-track/src/models/remoteHub";
import { localHubTracks } from "../localHub";
import { compileHub, exampleHub, fromView, type HubContext, type HubRow } from "./hub";

const ctx: HubContext = {
  genome: "hg38",
  types: new Set(["bigwig", "refbed", "biggenepred", "genomealign", "bed", "bam"]),
  indexed: new Set(["refbed", "genomealign", "bed", "bam"]),
};
const host = "https://data.example.org/";
const genes: HubRow = { type: "refbed", name: "Genes", url: host + "genes.gz" };
const signal: HubRow = { type: "bigwig", name: "Signal", url: host + "signal.bw" };

describe("WashU hub downloads", () => {
  it("round-trips display settings, metadata and both gene search formats through file and URL imports", () => {
    const indexUrl = host + "regions.csi";
    const searchIndex = host + "names.tsv.gz";
    const searchTrix = host + "models.ix";
    const result = compileHub([
      { ...genes, label: "My genes", indexUrl, searchIndex },
      { ...signal, flip: true, height: "50", color: "#8541ce", show: false,
        fields: [[" Sample ", " Brain "], ["Assay", "ATAC-seq"], ["", ""]] },
      { type: "biggenepred", name: "Models", url: host + "models.bb", searchTrix },
    ], ctx);
    expect(result.valid).toBe(true);
    expect(result.shown).toBe(2);
    const parser = new DataHubParser();
    for (const rows of [
      parser.getTracksInHub(JSON.parse(result.json), "Upload"),
      parseRemoteHub(result.json, "https://hubs.example.org/hub.json"),
    ]) {
      expect(rows).toMatchObject([
        { ...genes, label: "My genes", indexUrl, showOnHubLoad: true, options: { searchIndex } },
        { ...signal, flip: true, showOnHubLoad: false, options: { color: "#8541ce", height: 50 },
          metadata: { genome: "hg38", Sample: "Brain", Assay: "ATAC-seq" } },
        { name: "Models", showOnHubLoad: true },
      ]);
      expect(searchSources(rows, "hg38")).toMatchObject([
        { label: "My genes", namesUrl: searchIndex, indexUrl },
        { label: "Models", kind: "biggenepred", namesUrl: searchTrix, indexUrl: searchTrix + "x" },
      ]);
    }
  });

  it("exports a searchable hg38 example with one optional signal", () => {
    const hub = compileHub(exampleHub(), ctx);
    const tracks = parseRemoteHub(hub.json, host + "hub.json");
    expect(tracks.map(track => track.showOnHubLoad)).toEqual([true, true, false]);
    expect(searchSources(tracks, "hg38")).toMatchObject([{ namesUrl: tracks[0].url + ".names.tsv.gz" }]);
  });

  it("keeps search opt-in and removes fields left over from another format", () => {
    const hub = compileHub([
      { ...genes, searchTrix: host + "old.ix" },
      { ...signal, querygenome: "mm10", searchIndex: null },
      { type: "genomealign", name: "Mouse", querygenome: "mm10", url: host + "mouse.gz" },
    ], ctx);
    const rows = JSON.parse(hub.json);
    expect(rows[0].options).toBeUndefined();
    expect(rows[1]).toEqual({ ...signal, showOnHubLoad: true, metadata: { genome: "hg38" } });
    expect(rows[2].querygenome).toBe("mm10");
  });

  it("requires an explicit index when the track URL has its own query string", () => {
    const row = { ...genes, url: genes.url + "?version=2", searchIndex: null };
    expect(compileHub([row], ctx).valid).toBe(false);
    const result = compileHub([{ ...row, indexUrl: host + "regions.tbi?v=1" }], ctx);
    expect(JSON.parse(result.json)[0].options.searchIndex).toBe(genes.url + ".names.tsv.gz");
  });

  it("blocks download for an empty draft or duplicate source", () => {
    expect(compileHub([], ctx)).toMatchObject({ valid: false, json: "" });
    const duplicate = { ...genes, url: host + "folder/../genes.gz", name: "Copy" };
    const result = compileHub([genes, duplicate], ctx);
    expect(result.json).toBe("");
    expect(result.issues[1].join()).toMatch(/already/);
  });

  it.each<[Partial<HubRow>, RegExp]>([
    [{ type: "unsupported" }, /type/],
    [{ name: "   " }, /name/],
    [{ type: "genomealign" }, /query assembly/],
    [{ url: "genes.gz" }, /URL/],
    [{ url: "https://user:pass@data.example.org/genes.gz" }, /URL/],
    [{ url: genes.url + "?X-Amz-Signature=private" }, /URL/],
    [{ indexUrl: genes.url }, /coordinate index/],
    [{ indexUrl: host + "other.bai" }, /format/],
    [{ type: "bigwig", indexUrl: host + "old.tbi" }, /indexed/],
    [{ indexUrl: host + "genes.tbi?access_token=private" }, /URL/],
    [{ type: "bed", indexUrl: host + "genes.csi" }, /CSI/],
    [{ searchIndex: genes.url }, /searchIndex/],
    [{ type: "biggenepred", searchTrix: host + "a.ix", searchTrixIndex: host + "a.ix" }, /ixx/],
    [{ color: "url(https://example.org/private)" }, /color/],
    [{ height: "0.5" }, /Height/],
    [{ fields: [["x".repeat(129), "test"]] }, /128/],
    [{ fields: [["Sample", ""]] }, /metadata/],
    [{ fields: [["Sample", "A"], [" Sample ", "B"]] }, /metadata/],
    [{ fields: [["genome", "mm10"]] }, /metadata/],
    [{ fields: [["__proto__", "x"]] }, /metadata/],
  ])("reports invalid fields only on the affected row (%j)", (change, message) => {
    const { valid, json, issues } = compileHub([signal, { ...genes, ...change }], ctx);
    expect(valid).toBe(false);
    expect(json).toBe("");
    expect(issues[0]).toEqual([]);
    expect(issues[1].join()).toMatch(message);
  });
});

describe("tracks from the current view", () => {
  const track: ITrackModel = {
    ...genes, type: "refBed", id: "private", isSelected: true, label: "Old", flip: false,
    metadata: { genome: "hg38", Sample: "Brain", Assay: "RNA", Donor: "private" },
    options: { label: "Edited", flip: true, color: "red", height: 60, showLabels: true,
      searchIndex: host + "names.gz", accessToken: "private", backgroundColor: "url(https://private.example/a)" },
    apiConfig: { authorization: "private" }, details: { token: "private" }, datahub: "private",
  };

  it("selects only portable fields and the current label and orientation", () => {
    const row = fromView(track, ctx)!;
    expect(JSON.stringify(row)).not.toContain("private");
    expect(JSON.parse(compileHub([row], ctx).json)).toEqual([{
      ...genes, label: "Edited", showOnHubLoad: true,
      metadata: { genome: "hg38", Sample: "Brain", Assay: "RNA" },
      options: { color: "red", height: 60, showLabels: true, searchIndex: host + "names.gz" },
    }]);
    expect(track.options?.accessToken).toBe("private");
  });

  it("excludes local, composite, foreign and credential-bearing sources before preview", () => {
    const excluded: Partial<ITrackModel>[] = [
      { fileObj: new File([], "local") }, { files: [new File([], "local")] }, { isText: true },
      { tracks: [track] }, { metadata: { genome: "mm10" } }, { type: "ruler", url: "" },
      { url: "http://127.0.0.1/local" }, { url: "https://user:pw@data.example.org/genes" },
      { url: genes.url + "?token=private" }, { indexUrl: host + "index.tbi?sig=private" },
      { options: { searchIndex: host + "names?key=private" } },
      { type: "biggenepred", options: { searchTrix: host + "genes.ix", searchTrixIndex: "file:///private" } },
    ];
    for (const source of excluded) expect(fromView({ ...track, ...source }, ctx)).toBeUndefined();
  });
});

it("exports a local hub by basename and restores search from the matching files", () => {
  const filename = "My genes.refbed.gz";
  const files = [filename, filename + ".tbi", filename + ".names.tsv.gz"].map(name => new File(["private"], name));
  const localFiles = new Map(files.map(file => [file.name, file]));
  const row = { ...genes, url: filename, show: false, indexUrl: "old", searchIndex: "old" };
  const result = compileHub([row], { ...ctx, localFiles });
  expect(result.shown).toBe(1);
  const entries = JSON.parse(result.json);
  expect(entries).toEqual([{ type: "refbed", name: "Genes", filename, metadata: { genome: "hg38" } }]);
  const { tracks, warning } = localHubTracks(entries, files);
  expect(warning).toBe("");
  expect(searchSources(tracks, "hg38")[0].local?.names).toBe(files[2]);

  localFiles.delete(filename + ".tbi");
  expect(compileHub([row], { ...ctx, localFiles }).issues[0].join()).toContain(filename + ".tbi");
  expect(compileHub([{ ...signal, url: "missing.bw" }], { ...ctx, localFiles }).valid).toBe(false);
});
