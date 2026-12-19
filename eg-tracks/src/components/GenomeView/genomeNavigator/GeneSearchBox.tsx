import React, { FC } from "react";

import NavigationContext from "../../../models/NavigationContext";
import { position } from "../../../geneSearch/sources";
import Gene from "../../../models/Gene";
import GeneSearchBoxBase from "./GeneSearchBoxBase";

import type { GenomeConfig } from "../../../models/genomes/GenomeConfig";
import type { GenomeCoordinate, ITrackModel } from "../../../types/track-container";

interface GeneSearchBoxProps {
  navContext: NavigationContext; // The current navigation context
  onRegionSelected: (
    query: string | GenomeCoordinate,
    highlightSearch: boolean,
  ) => void;
  handleCloseModal: () => void;
  onNewHighlight?: (newStart: number, newEnd: number, geneName: string) => void;
  doHighlight: boolean;
  color: string;
  background: string;
  genomeConfig: GenomeConfig;
  tracks?: ITrackModel[];
  customGenome?: boolean;
  genomeId?: string;
}

const GeneSearchBox: FC<GeneSearchBoxProps> = ({
  navContext,
  onRegionSelected,
  handleCloseModal,
  doHighlight,
  color,
  background,
  genomeConfig, tracks, customGenome, genomeId,
}) => {
  const [error, setError] = React.useState("");
  const setViewToGene = (gene: Gene) => {
    const locus = gene.getLocus();
    const interval = navContext.convertGenomeIntervalToBases(locus)[0];
    if (interval) {
      const feature = navContext.convertBaseToFeatureCoordinate(interval.start).getName();
      const target = position(feature, locus.start, locus.end);
      let parsed;
      try {
        parsed = navContext.parse(target);
      } catch {
        // A region set may not contain the entire transcript.
      }
      if (parsed && parsed.start === interval.start && parsed.end === interval.end) {
        onRegionSelected(target, doHighlight);
        handleCloseModal();
        return;
      }
    }
    setError(gene.name + " is unavailable in the current region set.");
  };

  return (
    <>
      {error && <div role="alert">{error}</div>}
      <GeneSearchBoxBase
        onGeneSelected={setViewToGene}
        simpleMode={false}
        tracks={tracks}
        customGenome={customGenome}
        genomeId={genomeId}
        color={color}
        background={background}
        genomeConfig={genomeConfig}
      />
    </>
  );
};

export default GeneSearchBox;
