import React from "react";
import { position } from "../../../../geneSearch/sources";
import ChromosomeInterval from "../../../../models/ChromosomeInterval";
import Feature from "../../../../models/Feature";
// import { notify } from "react-notify-toast"
import RegionSet from "../../../../models/RegionSet";
import FlankingStrategy from "../../../../models/FlankingStrategy";
export const HoverInfo = ({
  atom,
  resolution,
  x,
  y,
  onNewViewRegion,
  viewRegion,
  removeHover,
  addToLabel,
  selectedSet,
  onSetSelected,
  genomeConfig,
}) => {
  if (!atom) return null;
  const navContext = viewRegion.getNavigationContext();
  const locus = new ChromosomeInterval(
    atom.chain,
    atom.properties.start,
    atom.properties.start + resolution,
  );

  const interval = navContext.convertGenomeIntervalToBases(locus)[0];
  const jumpToAtom = () => {
    if (!interval) return;
    onNewViewRegion(interval.start, interval.end);
    removeHover();
  };

  const addToRegionSetView = () => {
    const atomFeature = new Feature(undefined, locus);
    let newSet;
    if (selectedSet) {
      let useSelectedSet;

      if (typeof selectedSet === "object") {
        useSelectedSet = RegionSet.deserialize(selectedSet);
      } else {
        useSelectedSet = selectedSet;
      }
      newSet = useSelectedSet.cloneAndAddFeature(atomFeature);
    } else {
      const currentChrInterval = viewRegion.getGenomeIntervals()[0];
      const currentFeature = new Feature(undefined, currentChrInterval);
      newSet = new RegionSet(
        "3D set",
        [currentFeature, atomFeature],
        genomeConfig.genome,
        new FlankingStrategy(),
      );
    }
    onSetSelected(newSet);
  };

  const closeSetView = () => {
    onSetSelected(null);
  };

  const addAsShape = () => {
    addToLabel([locus], true);
  };

  const addAsArrow = () => {
    addToLabel([locus], false);
  };

  return (
    <div
      className="eg-3d-segment"
      style={{ left: `clamp(0px, ${x}px, 100% - 246px)`, top: `clamp(0px, ${y}px, 100% - 180px)` }}
      role="group"
      aria-label="3D segment"
    >
      <div>
        <strong>{position(locus.chr, locus.start, locus.end)}</strong>
        <button type="button" onClick={removeHover} aria-label="Close segment">×</button>
      </div>
      <span>{atom.properties.hap} · {resolution.toLocaleString()} bp</span>
      <button type="button" onClick={jumpToAtom} disabled={!interval}>
        {interval ? "Browser region" : "Outside current view context"}
      </button>
      <div>
        <button type="button" onClick={addToRegionSetView}>Add to set view</button>
        <button type="button" onClick={closeSetView} disabled={!selectedSet}>Close set view</button>
      </div>
      <div>
        <button type="button" onClick={addAsShape}>Label as shape</button>
        <button type="button" onClick={addAsArrow}>Label as arrow</button>
      </div>
    </div>
  );
};

HoverInfo.defaultProps = {
  atom: null,
  x: 0,
  y: 0,
};
