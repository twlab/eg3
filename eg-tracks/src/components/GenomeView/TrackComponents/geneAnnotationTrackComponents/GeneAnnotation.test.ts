import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FeatureSegment } from "../../../../models/FeatureSegment";
import Gene from "../../../../models/Gene";
import OpenInterval from "../../../../models/OpenInterval";
import GeneAnnotation from "./GeneAnnotation";

function draw(start: number, end: number, strand = "+", isReverse = false) {
  const gene = new Gene({
    id: "tx1", name: "Example", chrom: "1", strand,
    txStart: 100, txEnd: 200, cdsStart: 110, cdsEnd: 190,
    exonStarts: "100,180,", exonEnds: "120,200,",
  });
  const placedGene = {
    feature: gene,
    visiblePart: new FeatureSegment(gene, start - 100, end - 100),
    contextLocation: new OpenInterval(start, end),
    xSpan: new OpenInterval(0, end - start),
    isReverse,
  };
  return renderToStaticMarkup(createElement(GeneAnnotation, { placedGene }));
}

it("preserves strand arrows when either or both exons are outside the view", () => {
  const intron = draw(130, 170);
  expect(intron).toContain("<polyline");
  expect(intron).not.toContain("<rect");
  expect(draw(110, 160)).toContain("<polyline");
  expect(draw(140, 190)).toContain("<polyline");
  expect(draw(130, 170, "-")).not.toEqual(intron);
  expect(draw(130, 170, "-", true)).toEqual(intron);
});

it("omits arrows in coding exons, UTRs, and transcripts of unknown strand", () => {
  expect(draw(100, 120)).not.toContain("<polyline");
  expect(draw(100, 200, ".")).not.toContain("<polyline");
});
