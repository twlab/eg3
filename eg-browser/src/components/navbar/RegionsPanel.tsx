import React, { useRef, useState, KeyboardEvent } from "react";

import {
  GeneSearchBox, SnpSearchBox, isSnpSearchConfig,
  type DisplayedRegionModel, type GenomeConfig, type GenomeCoordinate, type ITrackModel,
} from "wuepgg3-track";
import Button from "@/components/ui/button/Button";
import { CheckIcon, ClipboardDocumentIcon } from "@heroicons/react/24/outline";
import "./RegionsPanel.css";

interface RegionsPanelProps {
  selectedRegion: DisplayedRegionModel;
  onRegionSelected: (
    query: string | GenomeCoordinate,
    highlightSearch: boolean,
  ) => void;
  contentColorSetup: { color: string; background: string };
  virusBrowserMode?: boolean;
  genomeConfig: GenomeConfig;
  tracks: ITrackModel[];
  genomeId: string;
  customGenome?: boolean;
  onClose: () => void;
}

const RegionsPanel: React.FC<RegionsPanelProps> = ({
  selectedRegion,
  onRegionSelected,
  contentColorSetup,
  virusBrowserMode,
  genomeConfig, tracks, customGenome, genomeId,
  onClose,
}) => {
  const [badInputMessage, setBadInputMessage] = useState("");
  const [doHighlight, setDoHighlight] = useState(false);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const regionInputId = React.useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleCopyCoordinates = async () => {
    try {
      await navigator.clipboard.writeText(coordinates);
      setCopyFailed(false);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1500);
    } catch {
      setCopyFailed(true);
    }
  };

  const handleHighlightToggle = () => setDoHighlight((prev) => !prev);

  const keyPress = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      // Closing restores focus to the region button. Do not activate it again.
      e.preventDefault();
      parseRegion();
    }
  };

  const parseRegion = () => {
    const query = inputRef.current?.value.trim() || "";
    let interval;
    try {
      interval = selectedRegion.getNavigationContext().parse(query);
    } catch {
      // The active context may not include this chromosome or feature.
    }
    if (!interval || !Number.isFinite(interval.start) ||
        !Number.isFinite(interval.end) || interval.start >= interval.end) {
      setBadInputMessage("Check the region name and coordinates for this genome or region set.");
      inputRef.current?.focus();
      return;
    }
    onRegionSelected(query, doHighlight);
    onClose();
  };

  const { color, background } = contentColorSetup;
  const coordinates = selectedRegion.currentRegionAsInput();

  const CopyIcon = copiedCoords ? CheckIcon : ClipboardDocumentIcon;

  return (
    <div className="eg-find" onClick={e => e.stopPropagation()}>
      <div className="eg-find-header">
        <button type="button" className="eg-find-copy" onClick={handleCopyCoordinates}
          aria-label={`Copy coordinates ${coordinates}`} title="Copy coordinates">
          <strong>{genomeId}</strong>
          <span>{coordinates}</span>
          <CopyIcon width={16} aria-hidden="true" />
          <span role="status">{copiedCoords ? "Copied" : ""}</span>
        </button>
        <label>
          <input type="checkbox" name="do-highlight" checked={doHighlight} onChange={handleHighlightToggle} />
          Highlight search
        </label>
      </div>
      {copyFailed && <p role="alert">Could not copy. Select the coordinates and copy them manually.</p>}

      <h2 className="eg-panel-heading">Gene search</h2>
      <GeneSearchBox
        tracks={tracks}
        genomeId={genomeId}
        customGenome={customGenome}
        navContext={selectedRegion.getNavigationContext()}
        onRegionSelected={onRegionSelected}
        doHighlight={doHighlight}
        handleCloseModal={onClose}
        color={color}
        background={background}
        genomeConfig={genomeConfig}
      />

      {!virusBrowserMode && isSnpSearchConfig(genomeConfig.snpSearch, genomeConfig.genome.getName()) && (
        <>
          <h2 className="eg-panel-heading">SNP search</h2>
          <SnpSearchBox
            navContext={selectedRegion.getNavigationContext()}
            onRegionSelected={onRegionSelected}
            handleCloseModal={onClose}
            color={color}
            background={background}
            doHighlight={doHighlight}
            genomeConfig={genomeConfig}
            customButton={Button}
          />
        </>
      )}

      <label className="eg-panel-heading" htmlFor={regionInputId}>Region search</label>
      <div className="eg-find-row">
        <input
          id={regionInputId}
          ref={inputRef}
          type="text"
          placeholder="e.g. chr1:1000-2000"
          aria-invalid={!!badInputMessage}
          aria-describedby={badInputMessage ? regionInputId + "-error" : undefined}
          onChange={() => setBadInputMessage("")}
          onKeyDown={keyPress}
        />
        <Button onClick={parseRegion} outlined>Go<span className="sr-only"> to region</span></Button>
      </div>
      {badInputMessage && <p role="alert" id={regionInputId + "-error"}>{badInputMessage}</p>}
    </div>
  );
};

export default RegionsPanel;
