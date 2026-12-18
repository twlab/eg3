import { describe, expect, it } from "vitest";
import { NameIndex } from "./names";

function row(name: string, i: number, gene = "", tx = "") {
  return [name, "chr1", i, i + 1, "+", gene, tx].join("\t");
}

describe("refBed name index", () => {
  it("ranks exact and unversioned ID hits ahead of prefixes and preserves the matched term", () => {
    const index = new NameIndex([
      row("TP53BP1", 1),
      row("TP53", 2, "ENSG001.9", "ENST001.1,ENST101.17"),
      row("A", 3, "TP53.4"),
      row("B", 4, "", "Tp53y"),
    ].join("\r\n"));
    expect(index.search(" tp53 ").map(h => [h.symbol, h.matched, h.rank])).toEqual([
      ["TP53", "TP53", 0], ["A", "TP53.4", 1], ["TP53BP1", "TP53BP1", 2], ["B", "Tp53y", 3],
    ]);
    expect(index.search("enst101")).toEqual([{
      symbol: "TP53", chrom: "chr1", start: 2, end: 3, strand: "+",
      matched: "ENST101.17", rank: 1, geneId: "ENSG001.9",
    }]);
    expect(index.search("ENST001.1")[0].rank).toBe(0);
    expect(index.search("ENST00").map(h => h.symbol)).toEqual(["TP53"]);
    expect(index.search("ENSG001")[0].rank).toBe(1);
    expect(index.search("tp35")[0].rank).toBe(4);
    expect(index.search("tp53x")).toEqual([]);
    expect(index.search("chr1")).toEqual([]);
    expect(index.search("")).toEqual([]);
  });

  it("matches punctuation literally, respects symbol suffixes and does not collapse repeated IDs", () => {
    const index = new NameIndex([
      row("RP1-2.1", 20), row("αβα", 80), row("A,+()", 3),
      row("first", 5, "", "NM_1.2"), row("second", 7, "", "NM_1.2"),
    ].join("\n") + "\n");
    expect(index.search("RP1-2")[0].rank).toBe(2);
    expect(index.search("RP1-2x1")).toEqual([]);
    expect(index.search("ΑΒΑ")[0].symbol).toBe("αβα");
    expect(index.search("A,+()")[0].symbol).toBe("A,+()");
    expect(index.search("NM_1.2").map(h => h.start)).toEqual([5, 7]);
  });

  it("keeps exact loci even when suggestions favor distinct symbols", () => {
    const rows = Array.from({ length: 756 }, (_, i) => row("RF00019", i, "", "ENST" + i));
    rows.push(row("RF00020", 1000, "", "ENST999"));
    const index = new NameIndex(rows.join("\n"));
    expect(index.search("RF00019")).toHaveLength(756);
    expect(index.search("RF0")).toHaveLength(50);
    expect(index.search("RF0").slice(0, 2).map(h => h.symbol)).toEqual(["RF00019", "RF00020"]);
    expect(index.search("ENST")).toHaveLength(50);
  });

  it.each(["", "not a TSV", row("gene", -1), row("", 5), row("gene", 5, "", ",x")])(
    "rejects malformed names files", value => expect(() => new NameIndex(value)).toThrow(),
  );
});
