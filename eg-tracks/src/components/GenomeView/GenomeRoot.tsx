import React, { lazy, memo, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ITrackContainerState } from "../../types";
import type TrackModel from "../../models/TrackModel";
import Gene from "../../models/Gene";
import { BASIC, needsFullBrowser, restoreHiddenRows } from "../../lib/browserFeatures";
import { MicroscopyContext, type MicroscopyImage } from "./TrackComponents/imageTrackComponents/Microscopy";
import useResizeObserver from "./TrackComponents/commonComponents/Resize";
import TrackManager from "./TrackManager";
import FetchDataWorker from "../../getRemoteData/createFetchWorker.ts?worker&inline";
import "./track.css";

const MAX_WORKERS = 5;
export const AWS_API = "https://lambda.epigenomegateway.org/v2";

// The linear browser doesn't need the docking library or its styles.
const G3dViewer = BASIC ? null : lazy(() => import("./TrackComponents/3dmol/G3dViewer"));
const LinkedViews = lazy(() => import("./LinkedViews"));

function LinearPane({ children }: { children: (width: number) => React.ReactNode }) {
  const [ref, size] = useResizeObserver();
  return <div ref={ref} style={{ overflowX: "hidden" }}>
    {size.width > 0 && children(size.width)}
  </div>;
}

const GenomeRoot: React.FC<ITrackContainerState> = memo(function GenomeRoot({
  tracks: allTracks,
  getGeneTabs,
  genomeConfig,
  highlights,
  legendWidth,
  showGenomeNav,
  showToolBar,
  onNewRegion,
  onNewHighlight,
  onTracksChange,
  onNewRegionSelect,
  onSetSelected,
  currentState,
  tool,
  Toolbar,
  viewRegion,
  userViewRegion,
  setScreenshotData,
  isScreenShotOpen,
  selectedRegionSet,
  darkTheme,
  height,
}) {

  const infiniteScrollWorkers = useRef<{
    worker: {
      fetchWorker: Worker;
      hasOnMessage: boolean;
      processingCount: number;
    }[];
  }>({
    worker: [],
  });
  const fetchGenomeAlignWorker = useRef<{
    fetchWorker: Worker;
    hasOnMessage: boolean;
  } | null>(null);

  // Keep unsupported rows in saved sessions, but never fetch them in a basic build.
  const unavailable = useMemo(() => BASIC
    ? allTracks.flatMap((track, index) => needsFullBrowser(track.type) ? [{ track, index }] : [])
    : [], [allTracks]);
  const tracks = useMemo(() => unavailable.length ? allTracks.filter(t => !needsFullBrowser(t.type)) : allTracks,
    [allTracks, unavailable]);
  const structures = useMemo(() => tracks.filter(track => track.type === "g3d"), [tracks]);
  const has3dTracks = structures.length > 0;
  const geneTabs = useMemo(
    () => has3dTracks ? getGeneTabs?.() : undefined,
    [has3dTracks, getGeneTabs],
  );
  const [gene, setGene] = useState<Gene>();
  const [image, setImage] = useState<MicroscopyImage>();
  // A second click after removing a label is a new request, even for the same isoform.
  const showGene = useCallback((next: Gene) => setGene(new Gene(next.dbRecord)), []);
  useLayoutEffect(() => {
    if (!has3dTracks) setGene(undefined);
    if (image && !tracks.some(track => track.id === image.trackId)) setImage(undefined);
  }, [has3dTracks, image, tracks]);

  // Some TrackManager listeners outlive the render that installed them.
  // Always merge linear edits with the currently open models, including after close.
  const latest = useRef({ structures, unavailable, onTracksChange });
  useLayoutEffect(() => { latest.current = { structures, unavailable, onTracksChange }; }, [structures, unavailable, onTracksChange]);
  const completeTracksChange = useCallback((linear: TrackModel[]) => {
    const { onTracksChange, structures, unavailable } = latest.current;
    onTracksChange(unavailable.length ? restoreHiddenRows(linear, unavailable) : [...linear, ...structures]);
  }, []);

  // TrackManager queues its first requests in a passive effect. Start the
  // workers before that effect, including after a StrictMode cleanup/replay.
  // Creating workers in render leaks them when React discards a render.
  useLayoutEffect(() => {
    if (!fetchGenomeAlignWorker.current && tracks.some(t => t.type === "genomealign")) {
      // A separate instance keeps alignment work off the track queue while
      // allowing both to share one copy of the reader code in the bundle.
      fetchGenomeAlignWorker.current = {
        fetchWorker: new FetchDataWorker(),
        hasOnMessage: false,
      };
    }

    const workers = infiniteScrollWorkers.current.worker;
    if (workers.length === 0) {
      const count = Math.min(tracks.length, MAX_WORKERS);
      for (let i = 0; i < count; i++) {
        workers.push({
          fetchWorker: new FetchDataWorker(),
          hasOnMessage: false,
          processingCount: 0,
        });
      }
    }
  }, [tracks]);

  // Keep in-flight work across track edits. Release it only at unmount.
  useLayoutEffect(() => () => {
    for (const { fetchWorker } of infiniteScrollWorkers.current.worker) {
      fetchWorker.terminate();
    }
    infiniteScrollWorkers.current.worker = [];
    fetchGenomeAlignWorker.current?.fetchWorker.terminate();
    fetchGenomeAlignWorker.current = null;
  }, []);

  const browser = (
    <MicroscopyContext.Provider value={setImage}>
      {unavailable.length > 0 && (
        <div role="status" style={{ padding: "6px 12px", fontSize: 14 }}>
          Open the full browser to view these tracks: {unavailable.map(({ track }) => track.label || track.name || track.type).join(", ")}
        </div>
      )}
      <LinearPane>
        {paneWidth => (
          <TrackManager
            tracks={tracks}
            legendWidth={legendWidth}
            windowWidth={Math.max(1, paneWidth - legendWidth - 36)}
            userViewRegion={userViewRegion}
            highlights={highlights}
            genomeConfig={genomeConfig}
            onNewRegion={onNewRegion}
            onNewRegionSelect={onNewRegionSelect}
            onNewHighlight={onNewHighlight}
            onTracksChange={completeTracksChange}
            tool={tool}
            Toolbar={Toolbar}
            viewRegion={viewRegion}
            showGenomeNav={showGenomeNav}
            showToolBar={showToolBar}
            isThereG3dTrack={has3dTracks}
            setScreenshotData={setScreenshotData}
            isScreenShotOpen={isScreenShotOpen}
            selectedRegionSet={selectedRegionSet}
            onExitRegionSet={selectedRegionSet && onSetSelected ? () => onSetSelected(null, null) : undefined}
            setShow3dGene={showGene}
            infiniteScrollWorkers={infiniteScrollWorkers}
            fetchGenomeAlignWorker={fetchGenomeAlignWorker}
            currentState={currentState}
            darkTheme={darkTheme}
          />
        )}
      </LinearPane>
    </MicroscopyContext.Provider>
  );

  if (!has3dTracks && !image) return height ? <div style={{ height }}>{browser}</div> : browser;
  return (
    <Suspense fallback={<div role="status">Opening linked views…</div>}>
      <LinkedViews
        browser={browser}
        genome={genomeConfig.genome.getName()}
        dark={darkTheme}
        height={height}
        structures={structures}
        image={image}
        onCloseImage={() => setImage(undefined)}
        onCloseStructures={closed => onTracksChange(tracks.filter(item => !closed.includes(item)))}
        renderStructure={track => G3dViewer && userViewRegion && (
          <G3dViewer
            tracks={tracks}
            g3dtrack={track}
            geneTabs={geneTabs}
            viewRegion={userViewRegion}
            genomeConfig={genomeConfig}
            geneFor3d={gene}
            onSetSelected={onSetSelected}
            onNewViewRegion={onNewRegionSelect}
            selectedSet={selectedRegionSet ?? null}
            darkTheme={darkTheme}
          />
        )}
      />
    </Suspense>
  );
});

export default GenomeRoot;
