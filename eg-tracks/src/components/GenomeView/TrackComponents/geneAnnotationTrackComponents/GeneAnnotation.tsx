import React from "react";
import AnnotationArrows from "../commonComponents/annotation/AnnotationArrows";
import { FeatureSegment } from "../../../../models/FeatureSegment";
import Gene from "../../../../models/Gene";
import {
  FeaturePlacer,
  PlacedFeature,
  PlacedSegment,
} from "../../../../models/getXSpan/FeaturePlacer";
import { getDrawColors } from "./GeneAnnotationScaffold";
const FEATURE_PLACER = new FeaturePlacer();
const HEIGHT = 9;
const UTR_HEIGHT = 5;
export const DEFAULT_OPTIONS = {
  color: "blue",
  backgroundColor: "var(--bg-color)",
  categoryColors: {
    coding: "rgb(101,1,168)",
    protein_coding: "rgb(101,1,168)",
    nonCoding: "rgb(1,193,75)",
    pseudogene: "rgb(230,0,172)",
    pseudo: "rgb(230,0,172)",
    problem: "rgb(224,2,2)",
    polyA: "rgb(237,127,2)",
    other: "#0c54b8",
  },
  hiddenPixels: 0.5,
  italicizeText: false,
  hideMinimalItems: false,
};

export interface GeneDisplayOptions {
  color?: string;
  backgroundColor?: string;
  categoryColors?: { [category: string]: string };
}

interface GeneAnnotationProps {
  placedGene: PlacedFeature; // Gene and its placement
  options?: GeneDisplayOptions;
  y?: number;
}

const GeneAnnotation: React.FC<GeneAnnotationProps> = (props: any) => {
  function _renderCenteredRects(
    placedSegments: PlacedSegment[],
    height: number,
    color: string,
    opacity: number = 1,
  ) {
    return placedSegments.map((placedSegment, index) => {
      const x = placedSegment.xSpan.start;
      const width = Math.max(placedSegment.xSpan.getLength(), 1);
      return (
        <rect
          key={index}
          x={x}
          y={(HEIGHT - height) / 2}
          width={width}
          height={height}
          fill={color}
          opacity={opacity}
        />
      );
    });
  }

  const placedGene = props.placedGene;
  const gene = placedGene.feature as Gene;
  const [xStart, xEnd] = placedGene.xSpan;
  const { color } = getDrawColors(gene, props.options);

  const centerY = HEIGHT / 2;
  const centerLine = (
    <line
      x1={xStart}
      y1={centerY}
      x2={xEnd}
      y2={centerY}
      stroke={color}
      strokeWidth={1.2}
    />
  );

  const { translated, utrs } = gene.getExonsAsFeatureSegments();
  const placedTranslated = FEATURE_PLACER.placeFeatureSegments(
    placedGene,
    translated,
  );
  const placedUtrs = FEATURE_PLACER.placeFeatureSegments(placedGene, utrs);
  const exonRects = _renderCenteredRects(placedTranslated, HEIGHT, color);

  const isToRight = gene.getIsReverseStrand() === placedGene.isReverse;
  // Find introns before clipping. At high zoom both flanking exons may
  // be off screen even when the intron fills the entire viewport.
  const introns: FeatureSegment[] = [];
  if (gene.strand === "+" || gene.strand === "-") {
    const blocks = [...translated, ...utrs].sort(
      (a, b) => a.relativeStart - b.relativeStart,
    );
    let previousEnd = blocks[0]?.relativeEnd;
    for (const { relativeStart, relativeEnd } of blocks) {
      if (relativeStart > previousEnd) {
        introns.push(new FeatureSegment(gene, previousEnd, relativeStart));
      }
      previousEnd = Math.max(previousEnd, relativeEnd);
    }
  }
  const intronArrows = FEATURE_PLACER.placeFeatureSegments(placedGene, introns)
    .map(({ xSpan }, i) => xSpan.getLength() >= 12 && (
      <AnnotationArrows
        key={i}
        startX={xSpan.start + 4}
        endX={xSpan.end - 2}
        height={HEIGHT}
        isToRight={isToRight}
        color={color}
      />
    ));
  const utrRects = _renderCenteredRects(placedUtrs, UTR_HEIGHT, color, 0.78);

  return (
    <React.Fragment>
      {centerLine}
      {exonRects}
      {intronArrows}
      {utrRects}
    </React.Fragment>
  );
};

export default GeneAnnotation;
