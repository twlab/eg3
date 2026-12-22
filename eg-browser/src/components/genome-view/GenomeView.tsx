import { changeRegionSet } from "@/lib/redux/regionSets";
import { editViewTracks } from "@/lib/redux/thunk/trackList";
import { LocalFileRecoveryContext } from "wuepgg3-track/src/lib/LocalFileRecoveryContext";
import { LocalFileRecovery } from "./LocalFileRecovery";
import { DNA, useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { useLocalReference } from "@/lib/localReferences";
import { sessionPosition } from "@/lib/sessionPosition";
import { siteConfig } from "@/lib/siteConfig";
import { useCurrentGenomeState } from "@/lib/hooks/useCurrentGenome";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, setCurrentSession, updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { memo, useCallback, useEffect } from "react";
import {
  selectDarkTheme,
  selectIsNavigatorVisible,
  selectIsToolBarVisible,
  selectTrackLegendWidth,
} from "@/lib/redux/slices/settingsSlice";
import { selectToolState } from "@/lib/redux/slices/utilitySlice";
import {
  selectScreenShotOpen,
  updateScreenShotData,
} from "@/lib/redux/slices/hubSlice";
import {
  GenomeCoordinate,
  IHighlightInterval,
  ITrackModel,
  RegionSet,
} from "wuepgg3-track";
import InteractionHost from "./interactions/InteractionHost";
import TrackContainerRepresentable from "./TrackRenderer";
import Toolbar from "./toolbar/Toolbar";

import { selectCurrentState } from "../../lib/redux/selectors";
import { fetchBundle } from "@/lib/redux/thunk/session";

// The view subscribes to its own inputs. Opening a menu or session panel
// in RootLayout should not send fresh callbacks through every track.
export default memo(function GenomeView() {
  const currentSession = useAppSelector(selectCurrentSession);
  const memory = useRememberedFiles();
  const issue = memory.issues.find(i => i.key === DNA);
  const { reference, connectionError, reconnect, setReference } = useLocalReference(currentSession);
  const currentState = useAppSelector(selectCurrentState);

  const dispatch = useAppDispatch();

  const toolState = useAppSelector(selectToolState);

  const { genome: genomeConfig, error: genomeError } = useCurrentGenomeState();
  const chromosomes = genomeConfig?.chromosomes;
  const recoverLocalTrack = useCallback((id: string) =>
    chromosomes && <LocalFileRecovery id={id} chromosomes={chromosomes} />, [chromosomes]);
  const isNavigatorVisible = useAppSelector(selectIsNavigatorVisible);
  const isToolBarVisible = useAppSelector(selectIsToolBarVisible);
  const isScreenShotOpen = useAppSelector(selectScreenShotOpen);
  const darkTheme = useAppSelector(selectDarkTheme);
  const legendWidth = useAppSelector(selectTrackLegendWidth);
  const bundleId =
    currentSession && currentSession.bundleId ? currentSession.bundleId : null;

  useEffect(() => {
    if (siteConfig.sessionProvider === "firebase" && bundleId) {
      dispatch(fetchBundle(bundleId));
    }
  }, [bundleId, dispatch]);

  // const bundleId = currentSession.bundleId;

  const setScreenshotData = (screenShotData: Record<string, unknown>) => {
    dispatch(updateScreenShotData(screenShotData));
  };

  const handleNewHighlight = (highlights: IHighlightInterval[]) => {
    dispatch(updateCurrentSession({ highlights }));
  };

  const handleTracksChange = (tracks: ITrackModel[]) => {
    dispatch(editViewTracks(tracks));
  };

  const handleNewRegion = (coordinate: GenomeCoordinate) => {
    dispatch(
      updateCurrentSession({
        userViewRegion: coordinate,
      }),
    );
  };

  const handleNewRegionSelect = (coordinate: GenomeCoordinate) => {
    dispatch(
      updateCurrentSession({
        viewRegion: coordinate,
        userViewRegion: coordinate,
      }),
    );
  };
  function handleSetSelected(
    set: RegionSet | null,
    coordinate: GenomeCoordinate | null,
  ) {
    if (!currentSession) return;
    // Adding a 3D selection creates a transient view, even when the starting
    // set came from the saved list.
    const view = set ? { ...set.serialize(), id: undefined } : null;
    if (view && currentSession.customGenome) view.customChromosomes = chromosomes;
    dispatch(changeRegionSet(currentSession.id, { type: "view", set: view, coordinate }));
  }

  if (currentSession && genomeError) {
    return (
      <div role="alert" className="mx-auto max-w-xl p-6 text-center">
        <p>Couldn’t open assembly <strong>{currentSession.genomeId}</strong>.</p>
        {currentSession.customGenome
          ? <p className="my-2">
              This view needs the same custom genome on this device. Ask the sender for a
              project ZIP or a hosted GenomeHub link. To open the ZIP, go to{" "}
              <strong>Choose a genome → Add custom genome → Open project</strong>.
            </p>
          : <p className="my-2">Check that the genome is available on this site or in your custom genomes.</p>}
        <button type="button" className="mr-4 underline" onClick={() => window.location.reload()}>Retry</button>
        <button type="button" className="underline" onClick={() => dispatch(setCurrentSession(null))}>Choose a genome</button>
      </div>
    );
  }

  if (memory.restoring) return <div className="px-3 py-1 text-sm" role="status">Checking local files…</div>;

  return currentSession &&
    genomeConfig &&
    (currentSession.genomeId === genomeConfig.name ||
      currentSession.genomeId === genomeConfig.id) ? (
    <>
    {memory.lookupError && currentSession.customGenome && !reference && <div role="alert" className="px-3 py-1 text-sm">
      {memory.lookupError} Automatic FASTA reconnection is paused.
      <button type="button" className="ml-2 underline" disabled={memory.busy}
        onClick={() => void memory.retry()}>Retry</button>
    </div>}
    {issue && !reference && <div role="alert" className="px-3 py-1 text-sm">
      {issue.message} To replace the FASTA, use Apps → Fetch Sequence.
      <button type="button" className="ml-2 underline" disabled={memory.busy}
        onClick={() => void memory.retry(issue)}>{issue.handle ? "Reconnect" : "Retry"}</button>
      {memory.error && <span> {memory.error}</span>}
    </div>}
    {connectionError && <div role="alert" className="px-3 py-1 text-sm">
      {connectionError} You can still browse tracks.
      <button type="button" className="ml-2 underline" onClick={() => reconnect(currentSession)}>Retry</button>
      <button type="button" className="ml-2 underline" onClick={() => setReference(currentSession)}>Dismiss</button>
    </div>}
    <LocalFileRecoveryContext.Provider value={memory.enabled ? recoverLocalTrack : null}>
    <InteractionHost key={currentSession.id} tracks={currentSession.tracks}>
      <TrackContainerRepresentable
        genomeName={currentSession.genomeId}
        customGenome={!!currentSession.customGenome}
        sequenceSource={reference?.source}
        tracks={currentSession.tracks}
        highlights={currentSession.highlights}
        genomeConfig={genomeConfig}
        legendWidth={legendWidth}
        showGenomeNav={isNavigatorVisible}
        showToolBar={isToolBarVisible}
        onNewRegion={handleNewRegion}
        onNewHighlight={handleNewHighlight}
        onTracksChange={handleTracksChange}
        onNewRegionSelect={handleNewRegionSelect}
        onSetSelected={handleSetSelected}
        viewRegion={currentSession?.viewRegion}
        userViewRegion={currentSession.userViewRegion}
        tool={toolState}
        Toolbar={{ toolbar: Toolbar }}
        selectedRegionSet={currentSession?.selectedRegionSet}
        setScreenshotData={setScreenshotData}
        isScreenShotOpen={isScreenShotOpen}
        overrideViewRegion={currentSession.selectedRegionSet
          ? currentSession.overrideViewRegion
          : sessionPosition(currentSession)}
        currentState={currentState}
        darkTheme={darkTheme}
        width={currentSession.width}
        height={currentSession.height}
      />
    </InteractionHost>
    </LocalFileRecoveryContext.Provider>
    </>
  ) : null;
});
