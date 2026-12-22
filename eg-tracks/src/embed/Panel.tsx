import { Component, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import GenomeViewer from "../components";
import GeneSearchBoxBase from "../components/GenomeView/genomeNavigator/GeneSearchBoxBase";
import type { ITrackModel } from "../types/track-container";
import type { ViewerInput } from "./api";
import type { Controller } from "./controller";
import { moveRegion } from "./region";
import "./panel.css";

// The package build collects the styles of every imported track into this string.
declare const __WUEPGG_CSS__: string;

function Navigation({ browser, customGenome }: { browser: Controller; customGenome: boolean }) {
  const { locus, tracks } = browser.snapshot();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  function go(value: string) {
    try {
      browser.setRegion(value);
      setSearching(false);
      setError("");
    } catch (e) {
      setError(e instanceof RangeError ? e.message : "Cannot open that region.");
    }
  }
  return <>
    <form className="nav" onSubmit={event => {
      event.preventDefault();
      go(String(new FormData(event.currentTarget).get("region")));
    }}>
      <strong>{browser.config.genome.getName()}</strong>
      <input key={locus.region} defaultValue={locus.region} name="region" aria-label="Genomic region" spellCheck={false} />
      <button type="submit">Go</button>
      <span className="controls">
        <button type="button" aria-label="Pan left" onClick={() => go(moveRegion(locus, 1, -0.5))}>←</button>
        <button type="button" aria-label="Zoom out" onClick={() => go(moveRegion(locus, 2))}>−</button>
        <button type="button" aria-label="Zoom in" onClick={() => go(moveRegion(locus, 0.5))}>+</button>
        <button type="button" aria-label="Pan right" onClick={() => go(moveRegion(locus, 1, 0.5))}>→</button>
        <button type="button" aria-expanded={searching} onClick={() => setSearching(!searching)}>Find gene</button>
      </span>
    </form>
    {error && <div role="alert">{error}</div>}
    {searching && <div className="search">
      <GeneSearchBoxBase genomeConfig={browser.config} tracks={tracks as ITrackModel[]}
        customGenome={customGenome} color="#1c384b" background="#fff"
        onGeneSelected={gene => {
          const { chr, start, end } = gene.getLocus();
          go(`${chr}:${start + 1}-${end}`);
        }} />
    </div>}
  </>;
}

// A malformed external row must not take down the host application.
class TrackBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <div role="alert">Cannot display these tracks.{" "}
          <button type="button" onClick={() => this.setState({ failed: false })}>Retry</button>
        </div>
      : this.props.children;
  }
}

export function Panel({ browser, options }: { browser: Controller; options: ViewerInput }) {
  const [shadow, setShadow] = useState<ShadowRoot>();
  const attach = useCallback((host: HTMLDivElement | null) => {
    if (host) setShadow(host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  }, []);
  const { locus, tracks, sequenceError } = useSyncExternalStore(browser.subscribe, browser.snapshot);
  const report = useRef(options.onTrackError);
  useEffect(() => { report.current = options.onTrackError; }, [options.onTrackError]);
  useEffect(() => {
    if (sequenceError) report.current?.({ name: "Reference DNA", message: sequenceError });
  }, [sequenceError]);
  return <div ref={attach} className="wuepgg-viewer">
    {shadow && createPortal(<>
      <style>{__WUEPGG_CSS__}</style>
      <section aria-label="WashU Epigenome Browser" data-theme="light">
        {options.showNavigation !== false && <Navigation browser={browser} customGenome={!!(options.customGenome || options.genomeUrl)} />}
        {sequenceError && <div role="alert">Reference DNA unavailable. {sequenceError}</div>}
        {tracks.length ? <TrackBoundary><GenomeViewer
          customGenome={browser.config} genomeName={browser.config.genome.getName()}
          viewRegion={locus.region} tracks={tracks} windowWidth={options.windowWidth}
          sequenceSource={browser.sequenceSource}
          onTrackError={options.onTrackError}
        /></TrackBoundary> : <div role="status">No tracks selected.</div>}
      </section>
    </>, shadow)}
  </div>;
}
