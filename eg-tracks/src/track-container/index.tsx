import {
  ITrackContainerRepresentableProps,
  ITrackModel,
} from "../types";
import { SequenceSourceContext } from "../lib/SequenceSourceContext";
import GenomeRoot from "../components/GenomeView/GenomeRoot";
import { useCallback, useMemo, useRef, useState } from "react";
import { TrackModel } from "../models/TrackModel";
import DisplayedRegionModel from "../models/DisplayedRegionModel";
import GenomeSerializer from "../genome-hub/GenomeSerializer";
import RegionSet from "../models/RegionSet";
import { geneSearchTabs } from "../geneSearch/sources";

/**
 * TrackContainerRepresentable serves as the boundary between the new serializable TrackModel and the previous
 * class-based TrackModel.
 *
 * New serializable state is actively converted to the class-based state and passed to the TrackContainer.
 */
export function TrackContainerRepresentable({
  tracks,
  highlights,
  genomeConfig: _genomeConfig,
  sequenceSource,
  genomeName: genomeId,
  customGenome,
  legendWidth,
  showGenomeNav,
  showToolBar,
  onNewRegion,
  onNewHighlight,
  onTracksChange,
  onNewRegionSelect,
  onSetSelected,
  viewRegion,
  userViewRegion,
  tool,
  Toolbar = {},
  selectedRegionSet,
  setScreenshotData,
  isScreenShotOpen,
  overrideViewRegion,
  currentState,
  darkTheme,
  height,
  width,
}: ITrackContainerRepresentableProps) {
  // const [forceViewRegionUpdate, setForceViewRegionUpdate] = useState(0);

  // MARK: Genome Config

  const genomeConfig = useMemo(() => {
    return GenomeSerializer.deserialize(_genomeConfig);
  }, [_genomeConfig]);

  // MARK: Tracks

  const trackCache = useRef(new Map<string, TrackModel>());
  const convertTrackModelToITrackModel = useCallback(
    (track: TrackModel): ITrackModel => ({
      name: track.name,
      type: track.type,
      filetype: track.filetype,
      options: track.options,
      flip: track.flip,
      details: track.details,
      url: track.url,
      indexUrl: track.indexUrl,
      metadata: track.metadata,
      ...(track.datahub && { datahub: track.datahub }),
      ...(track.type === "omeroidr" && { apiConfig: track.apiConfig }),
      queryEndpoint: track.queryEndpoint,
      querygenome: track.querygenome,
      id: track.id,
      isSelected: track.isSelected,
      fileObj: track.fileObj,
      files: track.files,
      changeConfigInitial: track.changeConfigInitial,
      isText: track.isText,
      ...(track.isText && { textConfig: track.textConfig }),
      genome: track.genome || genomeConfig.genome.getName(),
    }),
    [genomeConfig],
  );

  const convertedTracks = useMemo(() => {
    const cache = trackCache.current;

    const getCacheKey = (track: ITrackModel) => {
      return JSON.stringify({
        name: track.name,
        type: track.type,
        filetype: track.filetype,
        options: track.options,
        flip: track.flip,
        details: track.details,
        url: track.url,
        indexUrl: track.indexUrl,
        metadata: track.metadata,
        datahub: track.datahub,
        apiConfig: track.apiConfig,
        queryEndpoint: track.queryEndpoint,
        querygenome: track.querygenome,
        id: track.id,
        isSelected: track.isSelected,
        fileObj: track.fileObj,
        files: track.files,
        changeConfigInitial: track.changeConfigInitial,
        genome: track.genome,
        isText: track.isText,
        textConfig: track.textConfig,
        tracks: track.tracks,
        label: track.label,
      });
    };

    const result: TrackModel[] = [];
    const currentKeys = new Set<string>();

    for (const track of tracks) {
      const cacheKey = getCacheKey(track);
      currentKeys.add(cacheKey);
      if (!cache.has(cacheKey)) {
        cache.set(cacheKey, new TrackModel(track));
      }

      const model = cache.get(cacheKey)!;
      // The manager consumes this flag. A second edit can reuse the same rows
      // (for example a reorder while the first request is still pending).
      if (track.changeConfigInitial) model.changeConfigInitial = true;
      result.push(model);
    }

    for (const key of cache.keys()) {
      if (!currentKeys.has(key)) {
        cache.delete(key);
      }
    }

    return result;
  }, [tracks]);

  // Use the original defaults, even after a reference track has been
  // removed from the view. Only the 3D viewer needs to discover these tabs.
  const getGeneTabs = useCallback(() => geneSearchTabs(
    genomeConfig.annotationTracks, tracks, genomeConfig.genome.getName(), genomeId,
    !!(customGenome || _genomeConfig.customGenome), genomeConfig.defaultTracks,
  ), [genomeConfig, tracks, genomeId, customGenome, _genomeConfig.customGenome]);

  // Create a modified genomeConfig with updated defaultTracks
  const modifiedGenomeConfig = useMemo(() => {
    if (!genomeConfig) return genomeConfig;
    return {
      ...genomeConfig,
      defaultTracks: convertedTracks,
    };
  }, [genomeConfig, convertedTracks]);

  // MARK: View Region

  // Use the same feature order and orientation for the requested location,
  // the visible tracks and the coordinates sent back during a pan or zoom.
  const setContext = useMemo(() => {
    if (!selectedRegionSet) return null;
    try {
      return RegionSet.deserialize(selectedRegionSet).makeNavContext();
    } catch {
      // Keep a broken legacy set editable from the normal genome.
      return null;
    }
  }, [selectedRegionSet, genomeConfig]);

  // A pan updates userViewRegion only. It must not restart track loading.
  const convertedViewRegion = useMemo(() => {
    if (setContext) return DisplayedRegionModel.fromRegionSet(setContext, viewRegion);
    const context = genomeConfig.navContext;
    try {
      const interval = context.parse(viewRegion || userViewRegion || genomeConfig.defaultRegion);
      if (interval) return new DisplayedRegionModel(context, ...interval);
    } catch {
      // A saved feature name may not exist on the current assembly.
    }
    const fallback = context.parse(genomeConfig.defaultRegion);
    return new DisplayedRegionModel(context, fallback?.start, fallback?.end);
  }, [viewRegion, genomeConfig, setContext]);

  const convertedUserViewRegion = useMemo(() => {
    if (setContext) return DisplayedRegionModel.fromRegionSet(setContext, userViewRegion ?? viewRegion);
    const context = genomeConfig.navContext;
    try {
      const interval = context.parse(userViewRegion || overrideViewRegion || genomeConfig.defaultRegion);
      if (interval) return new DisplayedRegionModel(context, ...interval);
    } catch {
      // The requested view already has a safe assembly fallback.
    }
    return convertedViewRegion;
  }, [userViewRegion, genomeConfig, overrideViewRegion, setContext, viewRegion, convertedViewRegion]);

  const handleTracksChange = useCallback(
    (selectedTracks: TrackModel[]) => {
      onTracksChange(
        selectedTracks.map((item) => {
          const newITrackModel = convertTrackModelToITrackModel(item);
          if (item.tracks) {
            // check if there is a track that has multi source, like matplot, dynamic
            newITrackModel["tracks"] = item.tracks.map(
              convertTrackModelToITrackModel,
            );
          }

          return newITrackModel;
        }),
      );
    },

    [onTracksChange, convertTrackModelToITrackModel, selectedRegionSet],
  );
  // Scroll events can land between bases. Snap in context space before
  // splitting the interval into features and producing a navigation string.
  const regionForInput = useCallback(
    (start: number, end: number) => {
      const context = setContext ?? genomeConfig.navContext;
      return new DisplayedRegionModel(context, start, end);
    },
    [genomeConfig, setContext],
  );
  const handleNewRegion = useCallback(
    (start: number, end: number) => {
      onNewRegion(regionForInput(start, end).currentRegionAsInput());
    },
    [onNewRegion, regionForInput],
  );
  const handleSetRegion = useCallback(
    (set: RegionSet | null) => {
      const coordinate = set
        ? new DisplayedRegionModel(set.makeNavContext()).currentRegionAsInput()
        : genomeConfig.defaultRegion;
      onSetSelected(set, coordinate);
    },
    [genomeConfig, onSetSelected],
  );
  const handleNewRegionSelect = useCallback(
    (startbase: number, endbase: number, highlightSearch: boolean = false) => {
      const region = regionForInput(startbase, endbase);
      onNewRegionSelect(region.currentRegionAsInput());

      if (highlightSearch) {
        const newHightlight = {
          ...region.getContextCoordinates().serialize(),
          display: true,
          color: "rgba(0, 123, 255, 0.25)",
          tag: "",
        };
        const tmpHighlight = [...highlights, newHightlight];
        onNewHighlight(tmpHighlight);
      }
    },
    [
      regionForInput,
      onNewRegionSelect,
      highlights,
      onNewHighlight,
    ],
  );

  // History comparisons need the immutable session rows. The drawing models
  // acquire transient layout fields and can be edited by the settings menu.
  const history = useMemo(() => ({
    index: currentState?.index,
    limit: currentState?.limit,
    sourceTracks: tracks,
  }), [currentState, tracks]);

  const viewer = (
    <GenomeRoot
      tracks={convertedTracks}
      getGeneTabs={getGeneTabs}
      highlights={selectedRegionSet && !setContext ? [] : highlights}
      genomeConfig={modifiedGenomeConfig}
      legendWidth={legendWidth}
      showGenomeNav={showGenomeNav}
      showToolBar={showToolBar}
      onNewRegion={!onNewRegion ? () => {} : handleNewRegion}
      onNewHighlight={!onNewHighlight || (selectedRegionSet && !setContext) ? () => {} : onNewHighlight}
      onTracksChange={!onTracksChange ? () => {} : handleTracksChange}
      onNewRegionSelect={!onNewRegionSelect ? () => {} : handleNewRegionSelect}
      onSetSelected={!onSetSelected ? () => {} : handleSetRegion}
      viewRegion={convertedViewRegion}
      userViewRegion={convertedUserViewRegion}
      tool={tool}
      Toolbar={Toolbar}
      selectedRegionSet={setContext ? selectedRegionSet : null}
      setScreenshotData={setScreenshotData}
      isScreenShotOpen={isScreenShotOpen}
      currentState={history}
      darkTheme={darkTheme}
      width={width}
      height={height}
    />
  );
  return (
    <SequenceSourceContext.Provider value={sequenceSource}>
      {viewer}
    </SequenceSourceContext.Provider>
  );
}
