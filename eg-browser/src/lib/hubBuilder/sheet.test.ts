import { describe, expect, it } from "vitest";
import { compileHub } from "./hub";
import { columns, parseText, readTextTable, sheetTracks, suggestColumns } from "./sheet";

const host = "https://data.example.org/";
const signal = host + "signal.bw";
const convert = (rows: string[][]) => sheetTracks(rows, suggestColumns(rows[0]), "hg38");

describe("Delimited hub tables", () => {
  it("decodes quoted separators, doubled quotes, BOM and embedded newlines", () => {
    expect(parseText('\uFEFF"note,\there"\turl\r\n"two ""lines""\nhere"\tfile\r\n')).toEqual([
      ["note,\there", "url"], ['two "lines"\nhere', "file"],
    ]);
    expect(parseText('"a\tb",label\n1,"x,y"\n')).toEqual([["a\tb", "label"], ["1", "x,y"]]);
    expect(parseText("url\nhttps://example.org/a,b.bw", "\t")[1]).toEqual(["https://example.org/a,b.bw"]);
  });

  it("requires UTF-8 files and limits total pasted data", async () => {
    expect(await readTextTable(new File(["name\nβ"], "a.tsv"))).toEqual([["name"], ["β"]]);
    await expect(readTextTable(new File([new Uint8Array([0xff])], "b.csv"))).rejects.toThrow(/UTF-8/);
    expect(() => parseText("a".repeat(8 * 1024 * 1024 + 1))).toThrow(/8 MiB/);
    expect(convert([["url", "metadata." + "x".repeat(129)]]).errors[0]).toMatch(/metadata header/);
  });

  it("rejects broken quotes and binary content", () => {
    expect(() => parseText('name,url\n"first,track\nsecond,track')).toThrow(/Row 2.*unclosed/);
    expect(() => parseText('name,url\n"first"broken,track')).toThrow(/Row 2.*quote/);
    expect(() => parseText("abc\0")).toThrow(/UTF-8/);
  });

  it("limits CSV, TSV and workbook dimensions while allowing 5,000 data rows", () => {
    const csv = "url\n" + (signal + "\n").repeat(5000);
    expect(parseText(csv)).toHaveLength(5001);
    expect(() => parseText(csv + signal)).toThrow(/5,000/);
    expect(() => parseText("\t".repeat(100))).toThrow(/100 columns/);
    expect(convert([["url"], Array(101).fill("")]).errors[0]).toMatch(/100 columns/);
  });
});

describe("Hub column mapping", () => {
  it("recognizes display and metadata aliases and ignores unknown columns unless mapped", () => {
    const rows = parseText(
      "Track URL,Track type,name,options.label,Colour,height (px),visible,flip,Sample,Assay,metadata.Tissue,Notes\n" +
      signal + ',BigWig,Signal,"My, signal",#123456,50,NO,1,S1,ATAC,Brain,private');
    const mapping = suggestColumns(rows[0]);
    expect(mapping).toEqual(["url", "type", "name", "label", "color", "height", "showOnHubLoad",
      "flip", "Sample", "Assay", "metadata", "ignore"]);
    expect(mapping.every(id => columns[id])).toBe(true);
    const { tracks, errors } = sheetTracks(rows, mapping, "hg38");
    expect(errors).toEqual([]);
    expect(tracks[0]).toMatchObject({ type: "bigwig", name: "Signal", label: "My, signal",
      show: false, flip: true, color: "#123456", height: "50",
      fields: [["Sample", "S1"], ["Assay", "ATAC"], ["Tissue", "Brain"]] });
    mapping[11] = "metadata";
    expect(sheetTracks(rows, mapping, "hg38").tracks[0].fields).toContainEqual(["Notes", "private"]);
  });

  it("round-trips optional tracks, alignment and gene indexes through the hub compiler", () => {
    const { tracks, errors } = convert([
      ["url", "type", "indexUrl", "searchIndex", "searchTrix", "searchTrixIndex", "queryGenome", "assembly", "showOnHubLoad", "flip"],
      [signal + "?version=2", "", "", "", "", "", "", "hg38", "false", "off"],
      [host + "genes.gz", "", host + "a.tbi", host + "names.tsv.gz", "", "", "", "", "Y", "true"],
      [host + "models.bb", "", "", "", host + "a.ix", host + "b.ixx", "", "", "0", ""],
      [host + "align.gz", "GenomeAlign", "", "", "", "", "mm10", "", "", ""],
    ]);
    expect(errors).toEqual([]);
    expect(tracks[0].flip).toBe(false);
    const result = compileHub(tracks, {
      genome: "hg38", types: new Set(["bigwig", "refbed", "biggenepred", "genomealign"]),
      indexed: new Set(["refbed", "genomealign"]),
    });
    expect(result.valid).toBe(true);
    expect(JSON.parse(result.json)).toMatchObject([
      { name: "signal.bw", type: "bigwig", showOnHubLoad: false },
      { type: "refbed", flip: true, indexUrl: host + "a.tbi", options: { searchIndex: host + "names.tsv.gz" } },
      { type: "biggenepred", showOnHubLoad: false, options: { searchTrix: host + "a.ix", searchTrixIndex: host + "b.ixx" } },
      { type: "genomealign", querygenome: "mm10", showOnHubLoad: true },
    ]);
  });

  it("reports missing, ambiguous and reserved fields before applying the mapping", () => {
    expect(convert([["name"]]).errors[0]).toMatch(/File URL/);
    expect(convert([["url", "file url"]]).errors[0]).toMatch(/only one/);
    expect(convert([["url", "Sample", "metadata.sample"]]).errors[0]).toMatch(/only one/);
    expect(convert([["url", "metadata.__proto__"]]).errors[0]).toMatch(/metadata header/);
    expect(sheetTracks([["url", "name"]], ["url"], "hg38").errors[0]).toMatch(/each column/);
  });

  it("reports spreadsheet row numbers, including gaps, and keeps invalid rows out", () => {
    const result = convert([
      ["url", "genome", "show", "flip"],
      ["", "", "", ""],
      [signal, "mm10", "yes", ""],
      [signal, "hg38", "maybe", "up"],
      [signal],
      ["local.bw", "hg38", "", ""],
      [host + "genes.gz.tbi", "", "", ""],
    ]);
    expect(result.tracks).toEqual([]);
    expect(result.errors).toEqual([
      expect.stringMatching(/Row 3.*hg38/), expect.stringMatching(/Row 4.*Show/),
      expect.stringMatching(/Row 4.*Flip/), expect.stringMatching(/Row 5.*columns/),
      expect.stringMatching(/Row 6.*HTTP/), expect.stringMatching(/Row 7.*index/),
    ]);
  });

  it("flags incompatible or incomplete search index columns", () => {
    const result = convert([
      ["url", "searchIndex", "searchTrixIndex"],
      [signal, host + "names.tsv.gz", ""],
      [host + "genes.bb", "", host + "a.ixx"],
    ]);
    expect(result.errors).toEqual([expect.stringMatching(/Row 2.*refBed/), expect.stringMatching(/Row 3.*\.ix/)]);
  });
});
