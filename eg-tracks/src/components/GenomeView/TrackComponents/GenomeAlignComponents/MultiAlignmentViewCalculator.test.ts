import { describe, expect, it } from "vitest";
import AlignmentRecord from "../../../../models/AlignmentRecord";
import ChromosomeInterval from "../../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import Feature from "../../../../models/Feature";
import NavigationContext from "../../../../models/NavigationContext";
import { RegionExpander } from "../../../../models/RegionExpander";
import {
  MultiAlignmentViewCalculator,
  type PlacedMergedAlignment,
} from "./MultiAlignmentViewCalculator";

describe("mixed fine and rough genome alignments", () => {
  it.each(["+", "-"])(
    "splits the rough query at a fine track insertion on the %s strand",
    (strand) => {
      const context = new NavigationContext("primary", [
        new Feature("chr1", new ChromosomeInterval("chr1", 0, 1000)),
      ]);
      const region = new DisplayedRegionModel(context, 0, 100);
      const view = RegionExpander.makeIdentityExpander().calculateExpansion(
        region,
        1000,
      );
      const target = { chr: "chr1", start: 0, end: 100, strand: "+" };
      const half = "A".repeat(50);
      const fine = new AlignmentRecord({
        ...target,
        3: {
          id: "fine",
          genomealign: {
            chr: "chr2",
            start: 0,
            stop: 110,
            strand: "+",
            targetseq: half + "-".repeat(10) + half,
            queryseq: "A".repeat(110),
          },
        },
      });
      const rough = new AlignmentRecord({
        ...target,
        3: {
          id: "rough",
          genomealign: { chr: "chr3", start: 200, stop: 300, strand },
        },
      });

      const calculator = new MultiAlignmentViewCalculator("primary");
      const result = calculator.multiAlign(view, [
        { id: 1, query: "fine", isFineMode: true, records: [fine] },
        { id: 2, query: "rough", isFineMode: false, records: [rough] },
      ]);
      expect(result.fine.isFineMode).toBe(true);
      expect(result.rough.isFineMode).toBe(false);
      const groups = result.rough.drawData as PlacedMergedAlignment[];
      expect(groups).toHaveLength(1);
      const { queryXSpan, segments } = groups[0];
      expect(segments).toHaveLength(2);

      // Only the primary has a gap. The two halves of the query must meet.
      const [left, right] = segments
        .map((segment) => segment.queryXSpan!)
        .sort((a, b) => a.start - b.start);
      const midpoint = (queryXSpan.start + queryXSpan.end) / 2;
      expect(left.start).toBeCloseTo(queryXSpan.start);
      expect(left.end).toBeCloseTo(midpoint);
      expect(right.start).toBeCloseTo(midpoint);
      expect(right.end).toBeCloseTo(queryXSpan.end);
    },
  );
});
