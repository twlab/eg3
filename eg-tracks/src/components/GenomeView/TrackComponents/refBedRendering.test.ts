import { expect, it, vi } from "vitest";
import { formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

it("keeps the assembly chromosome from a refBed locus group", () => {
  const record = Object.freeze({
    chr: "1", start: 100, end: 200, 3: "110", 4: "190", 5: "+",
    6: "Example", 7: "tx1", 8: "coding", 9: "100,180,", 10: "120,200,",
  });
  function render(records: any[]) {
    const genes = formatDataByType(records, "refbed");
    if (!Array.isArray(genes)) throw new Error("Could not format refBed data");
    return genes[0].locus.chr;
  }
  expect(render([{ chr: "1", data: [record] }])).toBe("1");
  expect(render([{ chr: "chr1", data: [record] }])).toBe("chr1");
  expect(render([record])).toBe("chr1");
});
