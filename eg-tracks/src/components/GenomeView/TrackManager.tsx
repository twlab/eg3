import {
  createRef,
  memo,
  // startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const requestAnimationFrame = window.requestAnimationFrame;
const cancelAnimationFrame = window.cancelAnimationFrame;
import DisplayedRegionModel from "../../models/DisplayedRegionModel";
import OpenInterval from "../../models/OpenInterval";
import { FeatureSegment } from "../../models/FeatureSegment";
import ChromosomeInterval from "../../models/ChromosomeInterval";
import Feature from "../../models/Feature";
import NavigationContext from "../../models/NavigationContext";
import { trackOptionMap } from "./TrackComponents/defaultOptionsMap";
import TrackModel from "../../models/TrackModel";
import _, { throttle } from "lodash";
import ConfigMenuComponent from "../../trackConfigs/config-menu-components.tsx/TrackConfigMenu";
// import HighlightMenu from "./ToolComponents/HighlightMenu";
import TrackFactory from "./TrackComponents/TrackFactory";
import { SelectableGenomeArea } from "./genomeNavigator/SelectableGenomeArea";
import React from "react";
import { getTrackConfig } from "../../trackConfigs/config-menu-models.tsx/getTrackConfig";
import { trackUsingExpandedLoci } from "./TrackComponents/CommonTrackStateChangeFunctions.tsx/cacheFetchedData";
import {
  fetchPangenomeData,
  isLayoutTrackType,
  layoutPangenomeBand,
  PANGENOME_TRACK_TYPE,
} from "./TrackComponents/PangenomeComponents/fetchPangenomeData";
import { PangenomeViewProvider } from "./TrackComponents/PangenomeComponents/Visualization/pangenomeViewState";
import type { ViewMode } from "./TrackComponents/PangenomeComponents/Visualization/pangenomeViewState";
import { GRAPH_PART } from "./TrackComponents/PangenomeComponents/Visualization/VisualizationContainer";
import { OUTLINE_ROOM } from "./TrackComponents/PangenomeComponents/Visualization/AeroOutline";
import PangenomeViewSwitch from "./TrackComponents/PangenomeComponents/PangenomeViewSwitch";
import GraphPanel from "./TrackComponents/PangenomeComponents/GraphPanel/GraphPanel";
import type { PanelView } from "./TrackComponents/PangenomeComponents/GraphPanel/GraphPanel";
import { trackGlobalState } from "./TrackComponents/CommonTrackStateChangeFunctions.tsx/trackGlobalState";
import {
  panRemainder,
  panViewWindow,
} from "./TrackComponents/CommonTrackStateChangeFunctions.tsx/panWindow";
import { GenomeConfig } from "../../models/genomes/GenomeConfig";
import { niceBpCount } from "../../models/util";
import { GenomeCoordinate, ITrackModel, Tool } from "../../types";
import {
  GroupedTrackManager,
  numericalTracks,
  numericalTracksGroup,
} from "./TrackComponents/GroupedTrackManager";
import GenomeNavigator from "./genomeNavigator/GenomeNavigator";

import { SortableList } from "./TrackComponents/commonComponents/chr-order/SortableTrack";
import { interactionTracks } from "./TrackComponents/displayModeComponentMap";
import MetadataHeader from "./ToolComponents/MetadataHeader";
// import { fetchGenomicData } from "../../getRemoteData/fetchData";
// import { fetchGenomeAlignData } from "../../getRemoteData/fetchGenomeAlign";
import { arraysHaveSameTrackModels } from "../../util";
import { generateUUID } from "../../util";

import OutsideClickDetector from "./TrackComponents/commonComponents/OutsideClickDetector";
import MetadataSelectionMenu from "./ToolComponents/MetadataSelectionMenu";
import { ChevronRightIcon } from "@primer/octicons-react";
import EscapeHandlerContext from "../../lib/EscapeHandlerContext";
import { fetchGenomicData } from "../../getRemoteData/fetchFunctions";
import { LinearDrawingModel } from "../../models";

/**
 * Filters trackModels of type "genomealign" from the first array where their IDs
 * don't exist in the second array
 * @param {TrackModel[]} trackModelsArray1 - First array of trackModels to filter from
 * @param {TrackModel[]} trackModelsArray2 - Second array of trackModels to check IDs against
 * @returns {TrackModel[]} Array of trackModels with type "genomealign" whose IDs are not in the second array
 */

export function isInteger(str: string): boolean {
  const num = Number(str);

  return str !== null && !isNaN(num) && Number.isInteger(num);
}

export const convertTrackModelToITrackModel = (
  track: TrackModel,
): ITrackModel => ({
  name: track.name,
  type: track.type,
  filetype: track.filetype,
  options: track.options,
  url: track.url,
  indexUrl: track.indexUrl,
  metadata: track.metadata,
  queryEndpoint: track.queryEndpoint,
  querygenome: track.querygenome,
  id: track.id,
  isSelected: track.isSelected,
  tracks: track.tracks,
});
const groupManager = new GroupedTrackManager();

export const zoomFactors: { [key: string]: { [key: string]: any } } = {
  [Tool.ZoomOutOneThirdFold]: {
    factor: 4 / 3,
    text: "⅓×",
    title: "Zoom out 1/3-fold",
  },
  [Tool.ZoomOutOneFold]: {
    factor: 2,
    text: "1×",
    title: "Zoom out 1-fold (Alt+O)",
  },
  [Tool.ZoomOutFiveFold]: { factor: 5, text: "5×", title: "Zoom out 5-fold" },
  [Tool.ZoomInOneThirdFold]: {
    factor: 2 / 3,
    text: "⅓×",
    title: "Zoom in 1/3-fold",
  },
  [Tool.ZoomInOneFold]: {
    factor: 0.5,
    text: "1×",
    title: "Zoom in 1-fold (Alt+I)",
  },
  [Tool.ZoomInFiveFold]: { factor: 0.2, text: "5×", title: "Zoom in 5-fold" },
};

/* The legend inside the drawing, no column (see where columnWidth is
   worked out). Off since 2026-12-08, evening: the glass column in every
   view. LEGEND_INSIDE true brings the inside legend back, in every view
   with LEGEND_INSIDE_EVERY_VIEW true, in the pangenome view alone with it
   false. */
const LEGEND_INSIDE = false;
const LEGEND_INSIDE_EVERY_VIEW = true;

function sumArray(numbers: Array<any>) {
  let total = 0;
  for (let i = 0; i < numbers.length; i++) {
    total += numbers[i];
  }
  return total;
}
const MIN_VIEW_REGION_SIZE = 5;
/** How long a new band's draws wait for a track still fetching before the
    rest are drawn without it; see heldBandDraw. */
const BAND_WAIT_MS = 1500;

// Sub-pixel scrollLeft differences come from the browser snapping the scroll
// offset, not from the user panning, so anything under this is not a real move.
const DRAG_EPSILON_PX = 0.5;

export function objToInstanceAlign(alignment: { [key: string]: any }) {
  if (!alignment) {
    return;
  }
  let visRegionFeatures: Feature[] = [];

  for (let feature of alignment._navContext._features) {
    let newChr = new ChromosomeInterval(
      feature.locus.chr,
      feature.locus.start,
      feature.locus.end,
    );
    visRegionFeatures.push(
      new Feature(feature.name, newChr, feature.strand, feature.value),
    );
  }

  let visRegionNavContext = new NavigationContext(
    alignment._navContext._name,
    visRegionFeatures,
  );

  let visRegion = new DisplayedRegionModel(
    visRegionNavContext,
    alignment._startBase,
    alignment._endBase,
  );
  return visRegion;
}

export function bpNavToGenNav(bpNaletr: Array<any>, genome: GenomeConfig) {
  let genRes: Array<any> = [];
  for (let bpNav of bpNaletr) {
    let genomeFeatureSegment: Array<FeatureSegment> =
      genome.navContext.getFeaturesInInterval(
        "start" in bpNav ? bpNav.start : bpNav._startBase,
        "end" in bpNav ? bpNav.end : bpNav._endBase,
      );

    genRes.push(genomeFeatureSegment.map((item, _index) => item.getLocus()));
  }

  return genRes;
}
const reCalcAgg = new Set([
  "aggregateMethod",
  "smooth",
  "hiddenPixels",
  "displayMode",
  "height",
  "rowHeight",
  "maxRows",
  "hideMinimalItems",
  "sortItems",
  "smooth",
]);
interface TrackManagerProps {
  windowWidth: number;
  legendWidth: number;
  userViewRegion?: any;
  genomeConfig: any;
  highlights: Array<any>;
  tracks: Array<TrackModel>;
  onNewRegion: (startbase: number, endbase: number) => void;
  onNewHighlight: (highlightState: Array<any>) => void;
  onTracksChange: (trackSelected: TrackModel[]) => void;
  onNewRegionSelect: (
    startbase: number,
    endbase: number,
    highlightSearch: boolean,
  ) => void;
  tool: any;
  Toolbar: { [key: string]: any };
  viewRegion?: any;
  showGenomeNav?: boolean;
  showToolBar?: boolean;
  setScreenshotData: any;
  isScreenShotOpen: boolean;
  selectedRegionSet: any;
  setShow3dGene: any;
  infiniteScrollWorkers: React.MutableRefObject<{
    worker: {
      fetchWorker: Worker;
      hasOnMessage: boolean;
      processingCount: number;
    }[];
  } | null>;
  fetchGenomeAlignWorker: React.MutableRefObject<{
    fetchWorker: Worker;
    hasOnMessage: boolean;
  } | null>;
  isThereG3dTrack: boolean;
  currentState?: any;
  darkTheme: boolean;
}
const TrackManager: React.FC<TrackManagerProps> = memo(function TrackManager({
  windowWidth,
  legendWidth,
  genomeConfig,
  userViewRegion,
  highlights,
  tracks,
  viewRegion,
  onNewRegion,
  onNewHighlight,
  onTracksChange,
  onNewRegionSelect,
  tool,
  Toolbar,
  showGenomeNav,
  showToolBar,
  isThereG3dTrack,
  setScreenshotData,
  selectedRegionSet,
  isScreenShotOpen,
  setShow3dGene,
  infiniteScrollWorkers,
  fetchGenomeAlignWorker,
  currentState,
  darkTheme,
}) {
  const escapeRef = useContext(EscapeHandlerContext);
  //useRef to store data between states without re render the component
  const completedFetchedRegion = useRef<{ [key: string]: any }>({
    key: -0,
    done: {},
    groups: {},
    selected: {},
  });

  const initialLoad = useRef(true);
  const curGenomeConfig = useRef<any>(null);
  const useFineModeNav = useRef(false);
  const lastSelectedTool = useRef<string | null>("Drag");
  const dragOn = useRef(true);
  const prevWindowWidth = useRef<number>(0);
  /* Every view has the legend column, at the user's legendWidth (120 px by
     default), a glass panel a track (PLAN-tracks-gaps.md stage 2, in
     eg3/claude-memory), the pangenome view too (the user, 2026-12-08,
     evening: "change the legends back to the glass 120 width in pb and
     eg"). The column is beside the data, never over it; the view is the
     window less the column.
     The legend inside the drawing is still in the code (LEGEND_INSIDE):
     each track's name over its top-left (TrackHeader.tsx), a haplotype's
     on its bars (LaneLabels.tsx), and the view takes the column's width.
     It was the pangenome view's from 2026-12-06 (the user: "back to where
     the legend is inside the bar, and doesn't take 120 or legend width
     space"; PLAN-legend-inside.md) and every view's for some hours of
     2026-12-08 ("update eg browser with the new tracklegend"; asked,
     "Legend inside, every view").
     `isPangenome` switches the toolbar to the pangenome's. */
  const isPangenome = tracks.some(
    (track: any) => track.type === PANGENOME_TRACK_TYPE,
  );
  const legendInside =
    LEGEND_INSIDE && (isPangenome || LEGEND_INSIDE_EVERY_VIEW);
  const columnWidth = legendInside ? 0 : legendWidth;
  /* GenomeRoot gives the width less the user's column; the view gets back
     whatever its own column does not take. */
  const windowWidthRef = useRef<number>(
    windowWidth + legendWidth - columnWidth,
  );
  windowWidthRef.current = windowWidth + legendWidth - columnWidth;
  const trackManagerId = useRef("");
  const leftStartCoord = useRef(0);
  const rightStartCoord = useRef(0);
  const bpRegionSize = useRef(0);
  const pixelPerBase = useRef(0);
  const block = useRef<HTMLInputElement>(null);
  const bpX = useRef(0);
  const maxBp = useRef(0);
  const minBp = useRef(0);
  const selectedTracks = useRef<{ [key: string]: any }>({});

  const activeColorSelection = useRef<{
    metaDataKey: string;
    value: string;
  } | null>(null);
  const mousePositionRef = useRef({ x: 0, y: 0 });
  // const mouseGenomicPositionRef = useRef({ basePair: 0, chromosome: "" });
  const mouseRelativePositionRef = useRef({ x: 0, y: 0 });

  const horizontalLineRef = useRef<any>(0);
  const verticalLineRef = useRef<any>(0);
  const isMouseInsideRef = useRef(false);
  const parentRectCache = useRef<DOMRect | null>(null);
  const rafId = useRef<number | null>(null);
  const stateSize = useRef(currentState.limit);
  const stateIdx = useRef(currentState.index);
  /* The toolbar is sized by GenomeRoot's width, the view's less the
     user's column, in every view: in the pangenome view the drawing is
     wider, the toolbar's row is not. */
  const padding = Math.max(8, Math.min(12, windowWidth * 0.008));
  const fontSize = Math.max(12, Math.min(12, windowWidth * 0.009));

  const trackManagerState = useRef<any>({
    bundleId: "",
    customTracksPool: [],
    darkTheme: false,
    genomeName: genomeConfig.genome.getName(),
    highlights: [
      /* HighlightInterval objects */
    ],
    isShowingNavigator: true,
    layout: {
      global: {},
      layout: {},
      borders: [],
    },
    metadataTerms: [],
    regionSetView: null,
    regionSets: [],
    caches: {},
    globalConfig: {
      viewWindow: new OpenInterval(
        windowWidthRef.current,
        windowWidthRef.current * 2,
      ),
    },

    viewRegion: userViewRegion,
    trackLegendWidth: legendWidth,
    tracks: [],
  });

  const configMenuPos = useRef<{ [key: string]: any }>({});
  const lastDragX = useRef(0);

  //this is made for dragging so everytime the track moves it does not rerender the screen but keeps the coordinates
  const basePerPixel = useRef(0);
  const frameID = useRef(0);
  const trackWrapperRef = useRef<HTMLDivElement>(null);

  const lastX = useRef(0);
  const dragX = useRef(0);
  const hasGenomeAlign = useRef(false);
  /* A pangenome graph lays the band out the way an alignment does, and at
     every zoom: its room for longer alleles is there however far out. */
  const hasPangenome = useRef(false);
  /* The band whose pangenome data is held: see queueRegionToFetch. */
  const pangenomeBand = useRef<number | null>(null);
  /* Which view the pangenome graph is drawn in. Held here rather than by the
     graph's tracks: the toolbar switches it, the graph's rows are drawn in
     it, and each band is laid out for it - so the tracks under the graph
     stay under it. (Whether there is a graph, isPangenome, is worked out
     above, with the view's width.) */
  const [pangenomeView, setPangenomeView] = useState<ViewMode>("linear");
  /* Which bubbles are one site, in tube and variants view: the tube map's
     sets its columns, and so the room each band holds. */
  const [tubeGrouping, setTubeGrouping] = useState(0);
  const [variantGrouping, setVariantGrouping] = useState(0);
  /* Linear view, "Show gaps": room is let into the reference where a drawn
     row has an insertion, and each band is laid out with it (gapAxis.ts;
     PLAN-tracks-gaps.md stage 3 in eg3/claude-memory). Off by default. A
     test turns it on from the start with window.__pgvShowGaps. Removed and
     brought back on 2026-12-04, a gap capped at a twelfth of the band. */
  const [showGaps, setShowGaps] = useState<boolean>(
    () => (globalThis as { __pgvShowGaps?: boolean }).__pgvShowGaps === true,
  );
  const pangenomeSettings = {
    mode: pangenomeView,
    tubeGrouping,
    variantGrouping,
    gaps: showGaps,
  };
  const pangenomeViewRef = useRef(pangenomeSettings);
  pangenomeViewRef.current = pangenomeSettings;
  const pangenomeViewShown = useRef(JSON.stringify(pangenomeSettings));
  /** Fetches the band again from where the view is, as a history step
      does. */
  function refetchPangenomeFromView() {
    const updatedGenomeConfig = _.cloneDeep(genomeConfig);
    updatedGenomeConfig.defaultRegion = new OpenInterval(
      userViewRegion._startBase!,
      userViewRegion._endBase!,
    );
    updatedGenomeConfig.navContext = userViewRegion._navContext;
    curGenomeConfig.current = updatedGenomeConfig;
    preload.current = true;
    refreshState();
    initializeTracks();
  }
  useEffect(() => {
    const shown = JSON.stringify(pangenomeViewRef.current);
    if (pangenomeViewShown.current === shown) return;
    const wasVariants =
      JSON.parse(pangenomeViewShown.current).mode === "variants";
    pangenomeViewShown.current = shown;
    /* The linear and the tube view fetch each walk followed on to the next
       node the reference reads - the tube map is drawn from the linear
       view's rows - with the site tally asked for afterwards; the variants
       view asks for the walks with the tally in one reply, and past the
       other views' limit for walks cut at the context (fetchPangenomeData),
       so a change to or from the variants view fetches again; otherwise
       what is cached is laid out again. */
    if (wasVariants !== (pangenomeViewRef.current.mode === "variants")) {
      refetchPangenomeFromView();
      return;
    }
    relayoutPangenome();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [pangenomeView, tubeGrouping, variantGrouping, showGaps]);
  // TESTING no-sync (start): the toolbar's "No sync" button turns
  // syncScrollState off, so a pan updates neither the region nor the band.
  // A ref too, as a pan's settle runs from a timer an earlier render set.
  const [noSync, setNoSync] = useState(false);
  const noSyncRef = useRef(noSync);
  noSyncRef.current = noSync;
  // TESTING no-sync (end)
  const isToolSelected = useRef(false);
  const side = useRef("right");
  const isDragging = useRef(false);
  const rightSectionSize = useRef<Array<any>>([windowWidthRef.current]);
  const leftSectionSize = useRef<Array<any>>([]);
  const preloadedTracks = useRef<{ [key: string]: any }>({});
  const screenshotDataObj = useRef<{ [key: string]: any }>({});
  const preload = useRef<boolean>(false);
  const dataIdx = useRef(-0);
  const globalTrackState = useRef<{ [key: string]: any }>({
    rightIdx: 0,
    leftIdx: 1,
    viewWindow: new OpenInterval(
      windowWidthRef.current,
      windowWidthRef.current * 2,
    ),
    trackStates: {},
  });
  const updateLinePosition = useRef(
    throttle((x, y) => {
      horizontalLineRef.current.style.transform = `translateY(${y}px)`;
      verticalLineRef.current.style.transform = `translate3d(${x}px, 0, 0)`;
    }, 16),
  ).current;
  const scrollPanEnabled = true;
  const scrollRunwayWindows = 30;
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const lastPointerType = useRef("mouse");
  const dragXBase = useRef(0);
  const ignoreScrollRef = useRef(false);
  const scrollRafPending = useRef(false);
  const scrollRafId = useRef<number | null>(null);
  const scrollIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrollLeft = useRef(0);
  const needScrollReset = useRef(true);
  const scrollFastRef = useRef(false);
  const lastProcTimeRef = useRef(0);
  const lastProcSlRef = useRef(0);
  const pendingDrawRef = useRef<any>(null);
  /* Under a pangenome graph every band lays the reference out with its own
     gaps, so a track still showing the last band no longer lines up with
     one showing the next. A new band's draws are held until every track has
     its data - or BAND_WAIT_MS has passed - and drawn in one go. */
  const heldBandDraw = useRef<{
    draw: any;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const shownBandIdx = useRef<number | null>(null);
  /* The scroll correction a handoff computes, kept until the band's new
     drawing is committed (see onBandDrawn), so the two move in one frame. */
  const pendingReanchor = useRef<{
    dataIdx: number;
    targetDragX: number;
    dragAt: number;
  } | null>(null);
  const scrollDebug = useRef({ commits: 0, reanchors: 0 });
  const startingBpArr = useRef<Array<any>>([]);
  const viewWindowConfigData = useRef<{
    viewWindow: OpenInterval;
    groupScale: any;
    dataIdx: number;
    contextNavCoord: { [key: string]: any };
  } | null>(null);

  // these states are used to update the tracks with new fetch(data);
  // new track sections are added as the user moves left (lower regions) and right (higher region)
  // New data are fetched only if the user drags to the either ends of the track
  const [messageData, setMessageData] = useState<{ [key: string]: any }>({});
  const [trackComponents, setTrackComponents] = useState<Array<any>>([]);
  const [isShowingEditMenu, setIsShowingEditMenu] = useState(false);
  const [selectedTool, setSelectedTool] = useState<{ [key: string]: any }>({
    isSelected: false,
    title: "none",
  });
  const [draw, setDraw] = useState<{ [key: string]: any }>({});

  const [highlightElements, setHighLightElements] = useState<Array<any>>([]);
  const [configMenu, setConfigMenu] = useState<{ [key: string]: any } | null>(
    null,
  );
  const [metaSets, setMetaSets] = useState<{ [key: string]: any }>({
    suggestedMetaSets: new Set(),
    terms: new Array(),
    termValues: {} as { [term: string]: string[] },
  });

  const [viewWindowConfigChange, setViewWindowConfigChange] = useState<null | {
    [key: string]: any;
  }>(null);

  // MOUSE EVENTS FUNCTION HANDLER, HOW THE TRACK WILL CHANGE BASED ON WHAT THE USER DOES: DRAGGING, MOUSESCROLL, CLICK
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  // MARK: FetchQueue
  //popqueue when fetching data. Lifo
  const messageQueue = useRef<any>([]);

  const genomeAlignMessageQueue = useRef<any>([]);

  const curViewWindowRegion = useMemo(() => {
    if (
      draw?.completedFetchedRegion?.current?.key &&
      useFineModeNav.current &&
      globalTrackState.current.trackStates?.[
        draw?.completedFetchedRegion?.current?.key
      ]?.trackState?.genomicFetchCoord?.[genomeConfig.genome.getName()]
        ?.primaryVisData?.viewWindowRegion
    ) {
      const primaryVisData =
        globalTrackState.current.trackStates?.[
          draw.completedFetchedRegion.current.key
        ]?.trackState?.genomicFetchCoord?.[genomeConfig.genome.getName()]
          ?.primaryVisData;
      const viewWindowRegion = objToInstanceAlign(
        primaryVisData.viewWindowRegion,
      );

      return objToInstanceAlign(viewWindowRegion);
    } else {
      const primaryVisData =
        globalTrackState.current.trackStates?.[
          draw.completedFetchedRegion?.current.key
        ]?.trackState?.genomicFetchCoord?.[genomeConfig.genome.getName()]
          ?.primaryVisData;
      if (!primaryVisData) {
        return userViewRegion;
      }
      const viewWindowRegion = objToInstanceAlign(
        primaryVisData.viewWindowRegion,
      );
      return viewWindowRegion;
    }
  }, [draw]);

  useEffect(() => {
    if (highlights) {
      let highlightElement = createHighlight(highlights);
      if (highlightElement) setHighLightElements([...highlightElement]);
    }
  }, [curViewWindowRegion]);

  const throttleViewRegion = (callback, limit) => {
    let timeoutId: any = null;
    return (...args) => {
      if (!timeoutId) {
        callback(...args);
        timeoutId = setTimeout(() => {
          timeoutId = null;
        }, limit);
      }
    };
  };

  const onNewRegionSelectRef = useRef(onNewRegionSelect);
  onNewRegionSelectRef.current = onNewRegionSelect;

  const throttleOnNewRegionSelect = useRef(
    throttleViewRegion((startbase, endbase, highlightSearch) => {
      onNewRegionSelectRef.current(startbase, endbase, highlightSearch);
    }, 150),
  );

  function getMessageData() {
    const lociMap: {
      [trackId: string]: Array<{
        missingIdx: any;
        genomicLoci: any;
      }>;
    } = {};

    messageQueue.current.forEach((messageArr: any) => {
      if (messageArr && Array.isArray(messageArr)) {
        messageArr.forEach((message: any) => {
          if (message.trackModelArr && Array.isArray(message.trackModelArr)) {
            message.trackModelArr.forEach((trackModel: any) => {
              if (trackModel && trackModel.id) {
                if (!lociMap[trackModel.id]) {
                  lociMap[trackModel.id] = [];
                }
                lociMap[trackModel.id].push({
                  missingIdx: message.missingIdx,
                  genomicLoci: message.genomicLoci,
                });
              }
            });
            return;
          }
        });
      }
    });

    return lociMap;
  }

  // queueRegionToFetch stamps caches[id][idx].dataCache = null to mark a fetch
  // as in flight. Its "does this track still need data" test is
  // `"dataCache" in cache[idx]`, so a null that never gets filled reads as
  // "already has data" forever and the region is never retried. Whenever a
  // batch is abandoned instead of posted, clear the markers it left behind so
  // the next queueRegionToFetch asks for those regions again.
  function releaseInFlightMarkers(message: Array<any>) {
    if (!Array.isArray(message)) {
      return;
    }
    for (const dataToFetch of message) {
      const missingIdx = dataToFetch?.missingIdx;
      if (missingIdx === undefined || !isInteger(String(missingIdx))) {
        continue;
      }
      for (const trackModel of dataToFetch.trackModelArr ?? []) {
        const curTrackCache =
          trackManagerState.current.caches[`${trackModel.id}`];
        if (curTrackCache?.[missingIdx]?.dataCache === null) {
          delete curTrackCache[missingIdx].dataCache;
        }
      }
    }
  }

  const enqueueMessage = (message: Array<any>) => {
    messageQueue.current.push(message);

    processQueue();
  };
  const enqueueGenomeAlignMessage = (message: { [key: string]: any }) => {
    if (hasGenomeAlign.current && !useFineModeNav.current) {
      genomeAlignMessageQueue.current = [message];
    } else {
      genomeAlignMessageQueue.current.push(message);
    }

    processGenomeAlignQueue();
  };

  const processQueue = async () => {
    if (messageQueue.current.length === 0) {
      setMessageData({});
      return;
    }

    setMessageData(getMessageData());

    const message = messageQueue.current.pop();

    // A batch covers [trackDataIdx - 1, trackDataIdx, trackDataIdx + 1], which
    // is the same neighbourhood createInfiniteOnMessage draws from, so accept
    // it while it is still within one window of where the user is. With a
    // genomealign track the batch is held back until the alignment returns, and
    // an exact match dropped every batch the user had already scrolled past by
    // then - leaving those tracks stuck at dataCache: null.
    if (
      infiniteScrollWorkers.current &&
      infiniteScrollWorkers.current.worker.length > 0 &&
      message.length > 0 &&
      Math.abs(message[0].trackDataIdx - dataIdx.current) <= 1
    ) {
      for (const workerObj of infiniteScrollWorkers.current.worker) {
        if (workerObj.hasOnMessage === false) {
          workerObj.fetchWorker.onmessage = createInfiniteOnMessage;

          workerObj.hasOnMessage = true;
        }
      }

      // loop through and find least busy worker
      for (let j = 0; j < message.length; j++) {
        const newMessage = _.cloneDeep(message[j]);

        for (const track of message[j].trackModelArr) {
          // hic tracks are fetched on the main thread (no worker) and the
          // results are handed directly to createInfiniteOnMessage. dynamichic
          // is just several hic files in `tracks`, so it takes the same path —
          // hic data comes back as GenomeInteraction instances, and postMessage
          // would strip them down to plain objects.

          if (
            track.type === "hic" ||
            track.type === "dynamichic" ||
            track.type === "vcf"
          ) {
            fetchGenomicData([{ ...newMessage, trackModelArr: [track] }])
              .then((results) => {
                if (results) {
                  createInfiniteOnMessage({ data: results });
                }
              })
              .catch((error) => {
                console.error(`Error fetching ${track.type} data:`, error);
              });
            continue;
          }

          let leastBusyIdx = 0;
          let minCount =
            infiniteScrollWorkers.current.worker[0].processingCount;
          for (
            let i = 1;
            i < infiniteScrollWorkers.current.worker.length;
            i++
          ) {
            if (
              infiniteScrollWorkers.current.worker[i].processingCount < minCount
            ) {
              minCount =
                infiniteScrollWorkers.current.worker[i].processingCount;
              leastBusyIdx = i;
            }
          }

          infiniteScrollWorkers.current.worker[leastBusyIdx].processingCount++;
          infiniteScrollWorkers.current.worker[
            leastBusyIdx
          ].fetchWorker.postMessage([
            { ...newMessage, trackModelArr: [track], _workerIdx: leastBusyIdx },
          ]);
        }
      }
    } else {
      // Batch is too far behind the view (or there are no workers), so it is
      // dropped. Give back the in-flight markers it is holding so the regions
      // it covered can be re-requested.
      releaseInFlightMarkers(message);
    }
  };
  const processGenomeAlignQueue = () => {
    if (genomeAlignMessageQueue.current.length === 0) {
      return;
    }

    const message = genomeAlignMessageQueue.current.pop();
    if (
      message.trackToFetch?.some(
        (track: any) => track.type === PANGENOME_TRACK_TYPE,
      )
    ) {
      fetchPangenomeData(message, pangenomeViewRef.current)
        .then((data) => createGenomeAlignOnMessage({ data }))
        .catch((error) =>
          console.error("Error fetching the pangenome:", error),
        );
      return;
    }
    if (fetchGenomeAlignWorker.current) {
      if (fetchGenomeAlignWorker.current.hasOnMessage === false) {
        fetchGenomeAlignWorker.current.fetchWorker.onmessage =
          createGenomeAlignOnMessage;
        fetchGenomeAlignWorker.current.hasOnMessage = true;
      }
      fetchGenomeAlignWorker.current!.fetchWorker.postMessage(message);
    }
  };

  // MARK: mouseAction

  const handleMouseEnter = useCallback(() => {
    isMouseInsideRef.current = true;

    if (block.current) {
      parentRectCache.current = block.current.getBoundingClientRect();
    }
  }, []);

  const handleMouseLeave = useCallback(() => {
    isMouseInsideRef.current = false;

    parentRectCache.current = null;

    if (rafId.current !== null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }

    if (horizontalLineRef.current && verticalLineRef.current) {
      horizontalLineRef.current.style.display = "none";
      verticalLineRef.current.style.display = "none";
    }
  }, []);

  function scrollAnchorPx() {
    return scrollRunwayWindows * windowWidthRef.current;
  }

  function getDragX() {
    if (scrollPanEnabled && scrollRootRef.current && !needScrollReset.current) {
      return (
        dragXBase.current -
        (scrollRootRef.current.scrollLeft - scrollAnchorPx())
      );
    }
    return dragX.current;
  }

  /* Where the view is now on the reference contig, for the graph panel (the
     pangenome view's navigator), which draws it as a box: asked on every
     frame of a pan, so nothing is rounded. With it the contig's own stretch
     in the genome, which the panel shows whole to begin with. */
  function graphPanelView(): PanelView | null {
    const w = windowWidthRef.current;
    const nav = curGenomeConfig.current?.navContext;
    if (!(w > 0) || !nav) return null;
    const x = getDragX();
    let start: number;
    let bases: number;
    const held = useFineModeNav.current
      ? globalTrackState.current.trackStates?.[Math.ceil(x / w)]?.trackState
          ?.genomicFetchCoord?.[genomeConfig.genome.getName()]?.primaryVisData
          ?.viewWindowRegion
      : null;
    if (held && held._endBase > held._startBase) {
      bases = held._endBase - held._startBase;
      const into = panRemainder(x, w) - (x > 0 ? w : 0);
      start = held._startBase - (bases / w) * into;
    } else {
      bases = bpRegionSize.current;
      start = leftStartCoord.current + -x * basePerPixel.current;
    }
    if (!(bases > 0) || !Number.isFinite(start)) return null;
    /* The navigation context's bases to the contig's own: the piece of the
       genome most of the view is on. */
    const total = nav.getTotalBases();
    const pieces = nav.getFeaturesInInterval(
      Math.max(0, Math.floor(start)),
      Math.min(total, Math.max(1, Math.ceil(start + bases))),
      false,
    );
    let most: any = null;
    for (const piece of pieces) {
      if (!most || piece.getLength() > most.getLength()) most = piece;
    }
    if (!most) return null;
    const locus = most.getLocus();
    const pieceAt = nav.getFeatureStart(most.feature) + most.relativeStart;
    const onContig = locus.start + (start - pieceAt);
    const whole = most.feature.getLocus();
    return {
      contig: locus.chr,
      start: onContig,
      end: onContig + bases,
      contigStart: whole.start,
      contigEnd: whole.end,
    };
  }

  function releaseScrollGuard() {
    requestAnimationFrame(() => {
      ignoreScrollRef.current = false;
      const root = scrollRootRef.current;
      if (root && root.scrollLeft !== lastScrollLeft.current) {
        handleBandScroll();
      }
    });
  }

  function applyScrollTransforms() {
    const root = scrollRootRef.current;
    if (!root || !trackWrapperRef.current) {
      return;
    }
    const anchor = scrollAnchorPx();
    const counter = root.scrollLeft - anchor - dragXBase.current;
    const legendCounter = -(anchor + dragXBase.current);
    trackWrapperRef.current.style.transform = `translate3d(${anchor + dragXBase.current}px, 0, 0)`;
    trackWrapperRef.current
      .querySelectorAll(".Track-border-container")
      .forEach((border) => {
        (border as HTMLElement).style.transform =
          `translate3d(${counter}px, 0, 0)`;
      });
    trackComponents.forEach((component) => {
      if (component.legendRef.current) {
        (component.legendRef.current as HTMLElement).style.transform =
          `translate3d(${legendCounter}px, 0, 0)`;
      }
    });
  }

  function resetScrollToCenter() {
    const root = scrollRootRef.current;
    if (!root) {
      return;
    }
    ignoreScrollRef.current = true;
    const anchor = scrollAnchorPx();
    root.scrollLeft = anchor;
    // The browser snaps scrollLeft, so what lands is not exactly the anchor.
    // Fold that residual into dragXBase the way recenterBand does, otherwise
    // getDragX() reports a phantom offset before anything has been dragged.
    dragXBase.current += root.scrollLeft - anchor;
    lastScrollLeft.current = root.scrollLeft;
    lastProcSlRef.current = root.scrollLeft;
    applyScrollTransforms();
    releaseScrollGuard();
  }

  function clampScrollTo(targetDragXEff: number) {
    const root = scrollRootRef.current;
    if (!root) {
      return;
    }
    ignoreScrollRef.current = true;
    root.scrollLeft = dragXBase.current + scrollAnchorPx() - targetDragXEff;
    lastScrollLeft.current = root.scrollLeft;
    lastProcSlRef.current = root.scrollLeft;
    releaseScrollGuard();
  }

  // Grow the fetched-section runway ahead of the user while they pan. This is
  // the only piece of work that has to happen mid-gesture: without it the
  // clamp in processScroll walls them off as soon as they reach the edge of
  // the sections that already exist. It is deliberately structural only - no
  // onNewRegion, no viewWindow/bpInterval, no dataIdx move, no fetch. All of
  // that belongs to syncScrollState, which only settlePan calls.
  function extendScrollRunway(targetDragX: number) {
    const w = windowWidthRef.current;
    if (!curGenomeConfig.current || w <= 0) {
      return;
    }
    let guard = 0;
    while (guard < 6) {
      const rightEdge = sumArray(rightSectionSize.current);
      const leftEdge = sumArray(leftSectionSize.current);
      const growRight = targetDragX < 0 && -targetDragX >= rightEdge;
      const growLeft = targetDragX > 0 && targetDragX >= leftEdge;
      if (!growRight && !growLeft) {
        return;
      }
      // The new section belongs to the boundary being crossed, not to wherever
      // the pointer happens to be now, so build its view window from that.
      const edgeDragX = growRight ? -rightEdge : leftEdge;
      const edgeViewWindow = growRight
        ? new OpenInterval(-((edgeDragX % w) + -w), -((edgeDragX % w) + -w) + w)
        : new OpenInterval(
            w * 3 - ((edgeDragX % w) + w),
            w * 3 - (edgeDragX % w),
          );
      if (growRight) {
        rightSectionSize.current.push(w);
        createRegionTrackState(0, "right", edgeViewWindow);
      } else {
        leftSectionSize.current.push(w);
        createRegionTrackState(0, "left", edgeViewWindow);
      }
      guard += 1;
    }
  }

  function syncScrollState(commitRegion: boolean, overrideDragX?: number) {
    if (noSyncRef.current) return; // TESTING no-sync
    if (!curGenomeConfig.current) {
      return;
    }
    let curDragXVal =
      overrideDragX !== undefined ? overrideDragX : getDragX();
    /* Fine mode (an alignment zoomed in, or a pangenome; its linear view
       with "Show gaps", and its tube and variants views, let room in for
       longer alleles): only the band of
       dataIdx is laid out, and a band need not be a window each side of
       the view - squeezed to hold its gaps it can be a few pixels; a band
       at the genome's start or end is cut there. A release past the band's ends is taken back to the end it
       passed (the furthest place there is data for), and the band moved to
       is the next one that way, found from that place: past it, the place
       read off this band was not in it, and the view landed off the next
       band, blank. Not mid-pan: only when the pan is committed.
       A regular band - a window each side of the view, neither end of the
       genome in it (no gaps, or none that squeeze it) - is left as it was:
       there a window's pixels are a window's bases, the place a long pan
       reaches is right however far it went, and it travels its whole
       distance (the user, 2026-12-04). */
    let bandStep: number | null = null;
    const heldBand = useFineModeNav.current
      ? globalTrackState.current.trackStates?.[dataIdx.current]?.trackState
          ?.genomicFetchCoord?.[genomeConfig.genome.getName()]?.primaryVisData
      : null;
    const w = windowWidthRef.current;
    const heldRegion = heldBand?.visRegion;
    const regularBand =
      !!heldBand &&
      Math.abs(heldBand.viewWindow?.start - w) <= 1 &&
      Math.abs(heldBand.visWidth - 3 * w) <= 1 &&
      heldRegion?._startBase > 0 &&
      heldRegion?._endBase < heldRegion?._navContext?._totalBases;
    if (
      commitRegion &&
      !regularBand &&
      heldBand?.viewWindow &&
      heldBand.visWidth > 0
    ) {
      // The view's left edge in the held band's pixels (dragX = dataIdx * w
      // with the view at the band's own window: see checkDrawData).
      const bandX = heldBand.viewWindow.start + dataIdx.current * w;
      const x = bandX - curDragXVal;
      const lastX = Math.max(0, heldBand.visWidth - w);
      const placed = Math.min(lastX, Math.max(0, x));
      if (placed !== x) {
        curDragXVal = bandX - placed;
        clampScrollTo(curDragXVal);
      }
      const reached = Math.ceil(curDragXVal / w);
      if (reached !== dataIdx.current || placed !== x) {
        bandStep = x > heldBand.viewWindow.start ? -1 : 1;
        /* None past the genome's ends: a band holding its first (or last)
           base already is the furthest one that way. */
        if (
          (bandStep > 0 && heldRegion?._startBase <= 0) ||
          (bandStep < 0 &&
            heldRegion?._endBase >= heldRegion?._navContext?._totalBases)
        ) {
          bandStep = 0;
        }
      }
    }
    const shouldCommit =
      commitRegion &&
      Math.abs(curDragXVal - lastDragX.current) > DRAG_EPSILON_PX;
    if (shouldCommit) {
      lastDragX.current = curDragXVal;
    }

    // Which window this position falls in, and which way it is being read,
    // have to be resolved before the bp maths below. curDragXVal % windowWidth
    // is the offset *within* window ceil(curDragXVal / windowWidth), so pairing
    // it with the region of a stale dataIdx.current measures the offset from
    // the wrong window: the moment the user crosses a boundary the interval
    // snaps back by a full window. dataIdx.current is only moved to match at
    // the very bottom of this function, so read curDataIdx here instead.
    const curDataIdx = Math.ceil(curDragXVal / windowWidthRef.current);
    if (curDragXVal > 0 && side.current === "right") {
      side.current = "left";
    } else if (curDragXVal <= 0 && side.current === "left") {
      side.current = "right";
    }

    let curBp;
    let curBpInterval;
    const finePrimaryVisData =
      globalTrackState.current.trackStates?.[curDataIdx]?.trackState
        ?.genomicFetchCoord?.[genomeConfig.genome.getName()]?.primaryVisData;
    /* How far into its window the pan is, for the band it is in: on a
       window's edge to the left that is the window's whole width, not the 0
       of the plain remainder, which named the view, and handed it to the
       tracks, a window to the right of where it is drawn (panWindow.ts). */
    const panRem = panRemainder(curDragXVal, windowWidthRef.current);
    if (useFineModeNav.current && finePrimaryVisData?.viewWindowRegion) {
      curBpInterval = getRegionOffsetByX(
        objToInstanceAlign(finePrimaryVisData.viewWindowRegion),
        panRem - (side.current === "left" ? windowWidthRef.current : 0),
      );
      curBp = curBpInterval.start;
    } else {
      curBp = leftStartCoord.current + -curDragXVal * basePerPixel.current;
      /* Base 0 is the genome's first: a pan stopped there by processScroll's
         clamp is a view like any other (it was dropped, the region left as
         it was before the pan). */
      if (
        curBp > curGenomeConfig.current.navContext._totalBases ||
        curBp < 0
      ) {
        return;
      }
      trackManagerState.current.viewRegion._startBase = curBp;
      trackManagerState.current.viewRegion._endBase =
        curBp + bpRegionSize.current;
      curBpInterval = { start: curBp, end: curBp + bpRegionSize.current };
    }
    if (shouldCommit) {
      scrollDebug.current.commits += 1;
      onNewRegion(curBpInterval.start, curBpInterval.end);
    }
    bpX.current = curBp;

    const curViewWindow =
      side.current === "right"
        ? new OpenInterval(
            -(panRem + -windowWidthRef.current),
            -(panRem + -windowWidthRef.current) + windowWidthRef.current,
          )
        : new OpenInterval(
            windowWidthRef.current * 3 - (panRem + windowWidthRef.current),
            windowWidthRef.current * 3 - panRem,
          );

    if (windowWidthRef.current > 0) {
      if (
        -curDragXVal >= sumArray(rightSectionSize.current) &&
        curDragXVal < 0
      ) {
        rightSectionSize.current.push(windowWidthRef.current);
        createRegionTrackState(0, "right", curViewWindow);
      } else if (
        curDragXVal >= sumArray(leftSectionSize.current) &&
        curDragXVal > 0
      ) {
        leftSectionSize.current.push(windowWidthRef.current);
        /* The band being made is the next one to the left: on a window's
           edge it holds the view a window further in than the band the pan
           is in does, which is what the plain remainder gives. */
        createRegionTrackState(
          0,
          "left",
          new OpenInterval(
            ...panViewWindow(
              curDragXVal,
              windowWidthRef.current,
              curDragXVal % windowWidthRef.current,
            ),
          ),
        );
      }
    }

    globalTrackState.current.viewWindow = curViewWindow;

    /* The band to move to: in fine mode the next one past the held band,
       which holds the place found above, or the held band itself at the
       genome's ends (see bandStep); made if the pan never reached it. */
    const toIdx =
      bandStep === null ? curDataIdx : dataIdx.current + bandStep;
    if (bandStep && !globalTrackState.current.trackStates[toIdx]) {
      extendScrollRunway(
        bandStep < 0
          ? -sumArray(rightSectionSize.current)
          : Math.max(1, sumArray(leftSectionSize.current)),
      );
    }

    if (dataIdx.current === toIdx) {
      viewWindowConfigData.current = {
        viewWindow: curViewWindow,
        groupScale: null,
        dataIdx: curDataIdx,
        contextNavCoord: { start: curBp, end: curBp + bpRegionSize.current },
      };
    } else {
      if (useFineModeNav.current) {
        const curPrimaryVisData =
          globalTrackState.current?.trackStates?.[dataIdx.current]?.trackState
            ?.genomicFetchCoord?.[curGenomeConfig.current?.genome.getName()]
            ?.primaryVisData;
        const curViewRegion = objToInstanceAlign(curPrimaryVisData.visRegion);

        if (curViewRegion) {
          const visWidth = curPrimaryVisData.visWidth;
          const viewWindowStart = curPrimaryVisData.viewWindow?.start;

          const drawModel = new LinearDrawingModel(curViewRegion, visWidth);
          let segment;

          /* The view's left edge in this band's pixels. The same as reading
             it off the window moved into, as this did, when that window is
             the next one; right also when the pan went further. Kept in the
             band, as the old reading was, so a base is found there: a
             regular band's long pan lands by its pixels (checkDrawData), not
             by this place. */
          const newRegionXoffset = Math.min(
            visWidth - 1,
            Math.max(
              0,
              viewWindowStart +
                dataIdx.current * windowWidthRef.current -
                curDragXVal,
            ),
          );

          const newRegionBpStart = drawModel.xToBase(newRegionXoffset);

          try {
            segment = drawModel.xToSegmentCoordinate(newRegionXoffset);
          } catch (error) {}
          if (NavigationContext.isGapFeature(segment.feature)) {
            /* The edge is in a gap: room the band lets in, with no base of
               its own to land on. Anchor on the first base after it instead,
               and keep how far that is from the edge - left as it was, the
               band arriving next was placed by whatever an earlier handoff
               had kept, and under a long insertion that is a gap's width
               away. */
            if (hasPangenome.current && segment) {
              const afterBase =
                Math.floor(newRegionBpStart) +
                segment.feature.getLength() -
                segment.relativeStart;
              try {
                const after = curViewRegion
                  .getNavigationContext()
                  .convertBaseToFeatureCoordinate(afterBase);
                if (!NavigationContext.isGapFeature(after.feature)) {
                  const locus = after.getLocus();
                  const start = Math.floor(locus.start);
                  globalTrackState.current.newRegionBpStart = newRegionBpStart;
                  globalTrackState.current.genomicCoordStart = start + 1;
                  globalTrackState.current.newRegionLocus = {
                    chr: locus.chr,
                    start,
                    curDataIdx: dataIdx.current,
                    frac: 0,
                    pxFromEdge: drawModel.baseToX(afterBase) - newRegionXoffset,
                  };
                }
              } catch (error) {}
            }
          } else {
            const locus = segment.getLocus();

            const start = Math.floor(locus.start);

            globalTrackState.current.newRegionBpStart = newRegionBpStart;
            globalTrackState.current.genomicCoordStart = start + 1;
            // newRegionBpStart is a context coordinate in THIS region's
            // gap-inflated nav context. The region we are moving into inserts a
            // different set of gaps, so that number does not mean the same
            // position over there. The genomic locus does - keep it raw and
            // 0-based so the draw side can convert it into whichever context it
            // ends up holding.
            globalTrackState.current.newRegionLocus = {
              chr: locus.chr,
              start,
              // xToSegmentCoordinate floors the context base internally, so the
              // locus above has already lost the sub-base part of the position.
              // Keep it from the unfloored xToBase and add it back on the draw
              // side - at roughly 2px per base it is worth about 2px of view
              // window placement. The fraction is "how far into this base we
              // are", which means the same thing in either nav context.
              curDataIdx: dataIdx.current,
              frac: newRegionBpStart - Math.floor(newRegionBpStart),
            };
            // console.log(`${locus.chr}:${start + 1}`, newRegionBpStart, "1");
            // return `${locus.chr}:${Math.floor(locus.start)}`;
          }
        }
      }

      dataIdx.current = toIdx;

      if (globalTrackState.current.trackStates[toIdx]?.trackState.visData) {
        queueRegionToFetch(toIdx);
      }
    }
  }
  // syncAfter is skipped while a pan is still in flight: re-anchoring keeps the
  // effective dragX identical, so the only thing syncScrollState would do there
  // is push view/dataIdx updates mid-pan, which is what settlePan owns instead.
  function recenterBand(syncAfter: boolean = true) {
    const root = scrollRootRef.current;
    if (!root) {
      return;
    }
    const anchor = scrollAnchorPx();
    const effBefore = getDragX();
    ignoreScrollRef.current = true;
    root.scrollLeft = anchor;
    const actual = root.scrollLeft;
    dragXBase.current = effBefore + (actual - anchor);
    lastScrollLeft.current = actual;
    lastProcSlRef.current = actual;
    applyScrollTransforms();
    scrollDebug.current.reanchors += 1;
    if (syncAfter) {
      syncScrollState(false);
    }
    releaseScrollGuard();
  }

  function settlePan() {
    if (scrollIdleTimer.current !== null) {
      clearTimeout(scrollIdleTimer.current);
      scrollIdleTimer.current = null;
    }
    if (isDragging.current) {
      scheduleSettle();
      return;
    }
    // A scroll frame is usually still queued when the pointer comes up, and it
    // is what applies the edge clamps. Running it first means we read a final,
    // clamped position here. Otherwise this commits the unclamped dragX, the
    // frame then corrects it, and its own scheduleSettle commits a second time
    // -- the duplicate syncScrollState after checkDrawData.
    if (scrollRafPending.current) {
      if (scrollRafId.current !== null) {
        cancelAnimationFrame(scrollRafId.current);
      }
      processScroll();
      // processScroll always arms a settle on the way out; this one is it.
      if (scrollIdleTimer.current !== null) {
        clearTimeout(scrollIdleTimer.current);
        scrollIdleTimer.current = null;
      }
    }
    scrollFastRef.current = false;
    // A settle can be queued more than once for the same resting position: the
    // pointer release settles immediately, and a scroll rAF still in flight
    // from the tail of a fast drag schedules another one behind it. Only the
    // first of those has anything to commit.
    if (Math.abs(getDragX() - lastDragX.current) > DRAG_EPSILON_PX) {
      syncScrollState(true);
    }
    flushPendingDraw();
    const rootNow = scrollRootRef.current;
    if (
      rootNow &&
      Math.abs(rootNow.scrollLeft - scrollAnchorPx()) >
        2 * windowWidthRef.current
    ) {
      // The sync above already ran at this position and re-anchoring leaves the
      // effective dragX untouched, so recentering has nothing new to publish.
      recenterBand(false);
    }
  }

  const busyWorkerSettleDelayMs = 750;

  function scheduleSettle(delayMs: number = 160) {
    if (scrollIdleTimer.current !== null) {
      clearTimeout(scrollIdleTimer.current);
    }
    scrollIdleTimer.current = setTimeout(settlePan, delayMs);
  }

  function processScroll() {
    scrollRafPending.current = false;
    scrollRafId.current = null;
    const root = scrollRootRef.current;
    if (!root) {
      return;
    }
    if (needScrollReset.current) {
      return;
    }
    const w = windowWidthRef.current;
    if (w <= 0) {
      return;
    }
    const anchor = scrollAnchorPx();
    const totalBases = curGenomeConfig.current?.navContext?._totalBases;
    if (
      isToolSelected.current ||
      dragOn.current === false ||
      (totalBases !== undefined && bpRegionSize.current >= totalBases)
    ) {
      if (scrollFastRef.current) {
        scrollFastRef.current = false;
        flushPendingDraw();
      }
      clampScrollTo(dragXBase.current - (lastScrollLeft.current - anchor));
      applyScrollTransforms();
      return;
    }
    const nowT = performance.now();
    const procDt = nowT - lastProcTimeRef.current;
    const procDpx = Math.abs(root.scrollLeft - lastProcSlRef.current);
    if (procDt > 0 && procDt < 250) {
      scrollFastRef.current = procDpx / procDt > 1.2;
    }
    lastProcTimeRef.current = nowT;
    lastProcSlRef.current = root.scrollLeft;
    let dragXEff = dragXBase.current - (root.scrollLeft - anchor);
    let clamped = false;
    if (
      !useFineModeNav.current &&
      totalBases !== undefined &&
      basePerPixel.current > 0
    ) {
      const maxDragX = Math.max(
        0,
        leftStartCoord.current / basePerPixel.current - 0.5,
      );
      const minDragX =
        (leftStartCoord.current + bpRegionSize.current - totalBases) /
        basePerPixel.current;
      const bounded = Math.min(maxDragX, Math.max(minDragX, dragXEff));
      if (bounded !== dragXEff) {
        dragXEff = bounded;
        clamped = true;
      }
    }

    extendScrollRunway(dragXEff);
    const rightLimit = -(
      Math.floor(sumArray(rightSectionSize.current) + w) - 1
    );
    const leftLimit = Math.floor(sumArray(leftSectionSize.current) + w) - 1;
    if (dragXEff < rightLimit) {
      dragXEff = rightLimit;
      clamped = true;
    } else if (dragXEff > leftLimit) {
      dragXEff = leftLimit;
      clamped = true;
    }
    if (clamped) {
      clampScrollTo(dragXEff);
    } else {
      lastScrollLeft.current = root.scrollLeft;
    }
    applyScrollTransforms();
    if (Math.abs(root.scrollLeft - anchor) >= (scrollRunwayWindows - 3) * w) {
      recenterBand(false);
    }
    scheduleSettle();
  }

  function handleBandScroll() {
    if (ignoreScrollRef.current) {
      return;
    }
    if (scrollRafPending.current) {
      return;
    }
    scrollRafPending.current = true;
    scrollRafId.current = requestAnimationFrame(processScroll);
  }

  function updateScrollFreeze() {
    const root = scrollRootRef.current;
    if (!scrollPanEnabled || !root) {
      return;
    }
    const totalBases = curGenomeConfig.current?.navContext?._totalBases;
    const frozen =
      isToolSelected.current ||
      dragOn.current === false ||
      (totalBases !== undefined && bpRegionSize.current >= totalBases);
    root.style.overflowX = frozen ? "hidden" : "auto";
    root.style.overflowY = "hidden";
  }

  function handleMove(e: { clientX: number; clientY: number; pageX: number }) {
    if (isMouseInsideRef.current) {
      const parentRect =
        parentRectCache.current || block.current?.getBoundingClientRect();
      if (parentRect) {
        const x = e.clientX - parentRect.left;
        const y = e.clientY - parentRect.top;

        mousePositionRef.current = { x: e.clientX, y: e.clientY };
        mouseRelativePositionRef.current = { x, y };

        if (rafId.current !== null) {
          cancelAnimationFrame(rafId.current);
        }
        rafId.current = requestAnimationFrame(() => {
          if (horizontalLineRef.current && verticalLineRef.current) {
            horizontalLineRef.current.style.display = "block";
            verticalLineRef.current.style.display = "block";
            updateLinePosition(x, y);
          }
          rafId.current = null;
        });
      }
    } else {
      if (horizontalLineRef.current && verticalLineRef.current) {
        horizontalLineRef.current.style.display = "none";
        verticalLineRef.current.style.display = "none";
      }
    }

    if (scrollPanEnabled) {
      if (
        dragOn.current === false ||
        !isDragging.current ||
        isToolSelected.current ||
        lastPointerType.current === "touch" ||
        ((e as any).pointerType !== undefined &&
          (e as any).pointerType !== "mouse")
      ) {
        return;
      }
      const scrollDeltaX = lastX.current - e.pageX;
      lastX.current = e.pageX;
      const totalBasesForDrag =
        curGenomeConfig.current?.navContext?._totalBases;
      if (
        totalBasesForDrag !== undefined &&
        bpRegionSize.current >= totalBasesForDrag
      ) {
        return;
      }
      const root = scrollRootRef.current;
      if (root) {
        root.scrollLeft += scrollDeltaX;
      }
      return;
    }

    if (dragOn.current === false) {
      return;
    }
    if (!isDragging.current || isToolSelected.current) {
      return;
    }

    const deltaX = lastX.current - e.pageX;
    lastX.current = e.pageX;
    let tempDragX = dragX.current;
    tempDragX -= deltaX;

    const totalBases = curGenomeConfig.current?.navContext?._totalBases;

    // all datas in the view
    //  block all movement. this is for
    //  `selectedRegionSet &&
    // bpRegionSize === totalBases` , a region-set view loads the
    // full region into the full window (bpRegionSize === totalBases), and full
    // zoom-out does the same, so both are simply "whole region in view".
    if (totalBases !== undefined && bpRegionSize.current >= totalBases) {
      return;
    }

    if (
      side.current === "right" &&
      -tempDragX >=
        Math.floor(sumArray(rightSectionSize.current) + windowWidthRef.current)
    ) {
      return;
    } else if (
      side.current === "left" &&
      tempDragX >=
        Math.floor(sumArray(leftSectionSize.current) + windowWidthRef.current)
    ) {
      return;
    }

    if (
      !useFineModeNav.current &&
      totalBases !== undefined &&
      basePerPixel.current > 0
    ) {
      const projectedStartBp =
        leftStartCoord.current + -tempDragX * basePerPixel.current;
      if (
        projectedStartBp < 0 ||
        projectedStartBp + bpRegionSize.current > totalBases
      ) {
        return;
      }
    }
    dragX.current -= deltaX;

    //can change speed of scroll by mutipling dragX.current by 0.5 when setting the track position
    // .5 = * 1 ,1 =
    cancelAnimationFrame(frameID.current);

    frameID.current = requestAnimationFrame(() => {
      if (trackWrapperRef.current) {
        trackWrapperRef.current.style.transform = `translate3d(${dragX.current}px, 0, 0)`;
        trackWrapperRef.current
          .querySelectorAll(".Track-border-container")
          .forEach((border) => {
            (border as HTMLElement).style.transform =
              `translate3d(${-dragX.current}px, 0, 0)`;
          });
      }

      trackComponents.forEach((component) => {
        if (component.legendRef.current) {
          (component.legendRef.current as HTMLElement).style.transform =
            `translate3d(${-dragX.current}px, 0, 0)`;
        }
      });
    });
  }

  function handleMouseDown(e: any) {
    if (e.button !== 0) {
      return;
    }

    if (scrollPanEnabled && e.pointerType === "touch") {
      return;
    }
    isDragging.current = true;
    lastPointerType.current = e.pointerType || "mouse";
    lastX.current = e.pageX;

    if (horizontalLineRef.current && verticalLineRef.current) {
      horizontalLineRef.current.style.display = "none";
      verticalLineRef.current.style.display = "none";
    }
    e.preventDefault();
  }
  function getRegionOffsetByX(
    region: DisplayedRegionModel,
    xDiff: number,
  ): OpenInterval {
    // Why -1?  When the mouse moves to the right, parts on the left move into view.  Ergo, we're moving the view
    // region to the left.  Vice-versa for moving the mouse to the left.
    const basesPerPixel = region.getWidth() / windowWidthRef.current;
    const baseDiff = Math.round(-1 * basesPerPixel * xDiff);
    const navContext = region.getNavigationContext();
    const [start, end] = region.getContextCoordinates();

    const newStart = navContext.toGaplessCoordinate(
      Math.max(0, start + baseDiff),
    );
    const newEnd = navContext.toGaplessCoordinate(
      Math.min(end + baseDiff, navContext.getTotalBases() - 1),
    );
    return new OpenInterval(newStart, newEnd);
  }

  function currentRegionAsString(segments: FeatureSegment[]): string {
    /* Nothing of the genome in the interval: past its end. */
    if (segments.length === 0) return "";
    if (segments.length === 1) {
      return segments[0].toString();
    } else {
      const first = segments[0];
      const last = segments[segments.length - 1];

      return first.toStringWithOther(last);
    }
  }
  function areAllWorkersIdle(): boolean {
    if (
      !infiniteScrollWorkers.current ||
      infiniteScrollWorkers.current.worker.length === 0
    ) {
      return true;
    }

    return infiniteScrollWorkers.current.worker.every(
      (w) => w.processingCount === 0,
    );
  }
  function handleMouseUp() {
    isDragging.current = false;
    /* A handoff's correction held while the pointer was down, for a band
       already on screen. One still to be drawn takes it when it is. */
    const heldCorrection = pendingReanchor.current;
    if (
      scrollPanEnabled &&
      heldCorrection &&
      heldCorrection.dataIdx === shownBandIdx.current
    ) {
      pendingReanchor.current = null;
      clampScrollTo(
        heldCorrection.targetDragX + (getDragX() - heldCorrection.dragAt),
      );
    }
    if (horizontalLineRef.current && verticalLineRef.current) {
      horizontalLineRef.current.style.display = "block";
      verticalLineRef.current.style.display = "block";
    }
    if (scrollPanEnabled) {
      if (
        scrollIdleTimer.current !== null ||
        Math.abs(getDragX() - lastDragX.current) > DRAG_EPSILON_PX
      ) {
        if (areAllWorkersIdle()) {
          settlePan();
        } else {
          scheduleSettle(busyWorkerSettleDelayMs);
        }
      }
      return;
    }
    if (lastDragX.current === dragX.current || !curGenomeConfig.current) {
      return;
    }
    lastDragX.current = dragX.current;
    let curBp;
    let curBpInterval;
    if (
      useFineModeNav.current &&
      globalTrackState.current.trackStates?.[dataIdx.current]?.trackState
        ?.genomicFetchCoord[genomeConfig.genome.getName()]?.primaryVisData
        ?.viewWindowRegion
    ) {
      const primaryVisData =
        globalTrackState.current.trackStates?.[dataIdx.current]?.trackState
          ?.genomicFetchCoord[genomeConfig.genome.getName()]?.primaryVisData;

      curBpInterval = getRegionOffsetByX(
        objToInstanceAlign(primaryVisData.viewWindowRegion),
        (dragX.current % windowWidthRef.current) -
          (side.current === "left" ? windowWidthRef.current : 0),
      );
      curBp = curBpInterval.start;
      const genomeFeatureSegment: Array<FeatureSegment> =
        genomeConfig.navContext.getFeaturesInInterval(
          curBpInterval.start,
          curBpInterval.end,
        );

      const newCoordinate = currentRegionAsString(
        genomeFeatureSegment,
      ) as GenomeCoordinate;
    } else {
      curBp = leftStartCoord.current + -dragX.current * basePerPixel.current;

      if (
        curBp > curGenomeConfig.current.navContext._totalBases ||
        curBp <= 0
      ) {
        return;
      }
      trackManagerState.current.viewRegion._startBase = curBp;
      trackManagerState.current.viewRegion._endBase =
        curBp + bpRegionSize.current;
      curBpInterval = { start: curBp, end: curBp + bpRegionSize.current };
    }
    onNewRegion(curBpInterval.start, curBpInterval.end);

    bpX.current = curBp;

    const curDataIdx = Math.ceil(dragX.current / windowWidthRef.current);
    if (dragX.current > 0 && side.current === "right") {
      side.current = "left";
    } else if (dragX.current <= 0 && side.current === "left") {
      side.current = "right";
    }

    let curViewWindow =
      side.current === "right"
        ? new OpenInterval(
            -(
              (dragX.current % windowWidthRef.current) +
              -windowWidthRef.current
            ),
            -(
              (dragX.current % windowWidthRef.current) +
              -windowWidthRef.current
            ) + windowWidthRef.current,
          )
        : new OpenInterval(
            windowWidthRef.current * 3 -
              ((dragX.current % windowWidthRef.current) +
                windowWidthRef.current),
            windowWidthRef.current * 3 -
              (dragX.current % windowWidthRef.current),
          );

    if (
      -dragX.current >= sumArray(rightSectionSize.current) &&
      dragX.current < 0
    ) {
      rightSectionSize.current.push(windowWidthRef.current);

      createRegionTrackState(0, "right", curViewWindow);
    } else if (
      dragX.current >= sumArray(leftSectionSize.current) &&
      dragX.current > 0
    ) {
      leftSectionSize.current.push(windowWidthRef.current);
      createRegionTrackState(0, "left", curViewWindow);
    }
    globalTrackState.current.viewWindow = curViewWindow;
    if (dataIdx.current === curDataIdx) {
      viewWindowConfigData.current = {
        viewWindow: curViewWindow,
        groupScale: null,
        dataIdx: curDataIdx,
        contextNavCoord: { start: curBp, end: curBp + bpRegionSize.current },
      };
    } else {
      dataIdx.current = curDataIdx;

      if (
        globalTrackState.current.trackStates[curDataIdx]?.trackState.visData
      ) {
        queueRegionToFetch(curDataIdx);
        // if (!hasGenomeAlign.current && areAllWorkersIdle()) {
        //   queueRegionToFetch(curDataIdx);
        // } else if (hasGenomeAlign.current) {
        //   queueRegionToFetch(curDataIdx);
        // }
      }
    }
  }

  // MARK: GloCONFIG
  // FUNCTIONS HANDLER FOR WHEN CONFIG FOR TRACKS CHANGES OR WHEN USER IS SELECTING MULITPLE TRACKS
  // the trackmanager will handle the config menu when mutiple  tracks are selected otherwise each
  // track will create their own configmenu.
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________

  function handleRetryFetchTrack(id: string) {
    const curTrack = trackManagerState.current.caches[id];

    for (const cacheDataIdx in curTrack) {
      if (isInteger(cacheDataIdx)) {
        if ("dataCache" in trackManagerState.current.caches[id][cacheDataIdx]) {
          delete trackManagerState.current.caches[id][cacheDataIdx].dataCache;
        }
      }
    }

    delete completedFetchedRegion.current.done[id];
    queueRegionToFetch(dataIdx.current);
  }
  const handleReorder = useCallback(
    (order: Array<any>) => {
      const newOrder: Array<any> = [];
      for (const item of order) {
        newOrder.push(_.cloneDeep(item.trackModel));
      }

      trackManagerState.current.tracks = _.cloneDeep(newOrder);

      onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
    },
    [onTracksChange],
  );
  function updateGlobalTrackConfig(config: any) {
    if (!trackManagerState.current.globalConfig) {
      trackManagerState.current.globalConfig = {};
    }
    trackManagerState.current.globalConfig[`${config.trackModel.id}`] =
      _.cloneDeep(config);
  }
  function createConfigMenuData(
    trackId: any,
    key: string | number | null = null,
    value: string | number | null = null,
  ) {
    let menuComponents: Array<any> = [];
    let optionsObjects: Array<any> = [];
    const curtracks: Array<any> = [];
    const selectCount = Object.keys(selectedTracks.current).length;
    let fileInfos: { [key: string]: any } = {};
    for (const config in selectedTracks.current) {
      let trackModel = _.cloneDeep(
        trackManagerState.current.tracks.find(
          (trackModel) => trackModel.id === config,
        ) || null,
      );
      if (trackModel) {
        trackModel.options =
          trackManagerState.current.globalConfig &&
          trackManagerState.current.globalConfig[`${config}`] !== undefined &&
          trackManagerState.current.globalConfig[`${config}`].configOptions !==
            undefined
            ? _.cloneDeep(
                trackManagerState.current.globalConfig[`${config}`]
                  .configOptions,
              )
            : {};

        if (value && key === "displayMode") {
          trackModel.options!.displayMode = value;
        }
        if (value && key === "scoreScale") {
          trackModel.options!.scoreScale = value;
        }
        if (value && key === "yScale") {
          trackModel.options!.yScale = value;
        }
        if (trackModel.type === "hic") {
          fileInfos[`${trackModel.id}`] =
            trackManagerState.current.caches[`${trackModel.id}`]?.fileInfos;
        }

        trackModel.options!["trackId"] = config;
        const trackConfig = getTrackConfig(trackModel);
        const menuItems = trackConfig.getMenuComponents();

        menuComponents.push(menuItems);
        optionsObjects.push(trackModel.options);
        curtracks.push(trackModel);
      }
    }

    const commonMenuComponents: Array<any> = _.intersection(...menuComponents);

    let newUnique = generateUUID();
    return {
      key: newUnique,
      handleDelete,
      handleAdd,
      pageX: configMenuPos.current.left,
      pageY: configMenuPos.current.top,
      viewportX: configMenuPos.current.viewportX,
      viewportY: configMenuPos.current.viewportY,
      onConfigMenuClose: onConfigMenuClose,
      selectCount: selectCount,
      configOptions: optionsObjects,
      items: commonMenuComponents,
      onConfigChange,
      blockRef: block,
      tracks: curtracks,
      fileInfos: fileInfos,
      trackId: trackId,
    };
  }

  function onConfigChange(
    key: string,
    value: string | number | boolean,
    trackId: string | null = null,
  ) {
    let newSelected: { [key: string]: any } = {};
    // these are options that changes the configMenu so we need to recreate the
    // the configmenu

    let groupChange = false;
    if (key === "displayMode" || key === "scoreScale" || key === "yScale") {
      setConfigMenu(
        createConfigMenuData(trackId, key, value as string | number),
      );
    }
    // separate label because we don't to apply label to all tracks
    if (key === "label" && trackId) {
      trackManagerState.current.tracks.map((item) => {
        if (item.id === trackId) {
          let oldOption = _.cloneDeep(item.options);
          let newVal = _.cloneDeep(value);
          item.options = { ...oldOption, [key]: String(newVal) };
          newSelected[`${trackId}`] = { [key]: value };
        }
      });
    } else {
      trackManagerState.current.tracks.map((item) => {
        if (item.isSelected) {
          let oldOption = _.cloneDeep(item.options);
          let newVal = _.cloneDeep(value);
          item.options = { ...oldOption, [key]: newVal };
          newSelected[`${item.id}`] = { [key]: value };
          if (key === "normalization" || key === "binSize") {
            updateGlobalTrackConfig({
              configOptions: {
                ...(trackManagerState.current.globalConfig &&
                trackManagerState.current.globalConfig[`${item.id}`]
                  ? trackManagerState.current.globalConfig[`${item.id}`]
                      .configOptions
                  : {}),
                ...item.options,
              },
              trackModel: item,
              id: item.id,
              usePrimaryNav: false,
            });

            const curCacheTrack = trackManagerState.current.caches[item.id];
            for (const cacheDataIdx in curCacheTrack) {
              if (isInteger(cacheDataIdx)) {
                if (
                  "dataCache" in
                  trackManagerState.current.caches[item.id][cacheDataIdx]
                ) {
                  completedFetchedRegion.current.done[key] = false;
                  trackManagerState.current.caches[item.id][cacheDataIdx] = {};
                }
              }
            }
          } else if (key === "yMax" || key === "yMin" || key === "yScale") {
            const cfgForItem =
              trackManagerState.current.globalConfig &&
              trackManagerState.current.globalConfig[item.id] &&
              trackManagerState.current.globalConfig[item.id].configOptions
                ? trackManagerState.current.globalConfig[item.id].configOptions
                : null;

            const groupVal = cfgForItem ? cfgForItem.group : null;

            if (groupVal) {
              groupChange = true;
              for (const cfgId in trackManagerState.current.globalConfig) {
                const cfg = trackManagerState.current.globalConfig[cfgId];
                if (
                  cfg &&
                  cfg.configOptions &&
                  cfg.configOptions.group === groupVal
                ) {
                  // update only this key on the group's configOptions
                  cfg.configOptions = { ...cfg.configOptions, [key]: value };

                  const tm = trackManagerState.current.tracks.find(
                    (t: any) => `${t.id}` === `${cfgId}`,
                  );

                  if (tm) {
                    let oldOption = _.cloneDeep(tm.options);
                    let newVal = _.cloneDeep(value);
                    tm.options = { ...oldOption, [key]: newVal };
                    newSelected[`${cfgId}`] = { [key]: value };

                    updateGlobalTrackConfig({
                      configOptions: {
                        ...(trackManagerState.current.globalConfig &&
                        trackManagerState.current.globalConfig[`${cfgId}`]
                          ? trackManagerState.current.globalConfig[`${cfgId}`]
                              .configOptions
                          : {}),
                        ...tm.options,
                      },
                      trackModel: tm,
                      id: cfgId,
                      usePrimaryNav: false,
                    });
                  } else {
                    // ensure global config persists even if trackModel not present
                    updateGlobalTrackConfig({
                      configOptions: { ...cfg.configOptions },
                      trackModel: null,
                      id: cfgId,
                      usePrimaryNav: false,
                    });
                  }
                }
              }
            } else {
              try {
                const idStr = `${item.id}`;
                const tm =
                  trackManagerState.current.tracks.find(
                    (t: any) => `${t.id}` === idStr,
                  ) || null;
                let currentOptions: any = {};
                if (
                  trackManagerState.current.globalConfig &&
                  trackManagerState.current.globalConfig[idStr]
                ) {
                  currentOptions =
                    trackManagerState.current.globalConfig[idStr]
                      .configOptions || {};
                } else if (tm) {
                  currentOptions = {
                    ...(trackOptionMap[tm.type]
                      ? trackOptionMap[`${tm.type}`].defaultOptions
                      : {}),
                    ...(tm.options || {}),
                  };
                }

                const merged = { ...currentOptions, ...newSelected[idStr] };

                updateGlobalTrackConfig({
                  configOptions: merged,
                  trackModel: tm,
                  id: idStr,
                  trackIdx: trackManagerState.current.tracks.findIndex(
                    (t: any) => `${t.id}` === idStr,
                  ),
                });
              } catch (e) {}
            }
          } else {
            if (key === "aggregateMethod") {
              const curCacheTrack = trackManagerState.current.caches[item.id];
              for (const cacheDataIdx in curCacheTrack) {
                if (isInteger(cacheDataIdx)) {
                  if (
                    "xvalues" in
                    trackManagerState.current.caches[item.id][cacheDataIdx]
                  ) {
                    delete trackManagerState.current.caches[item.id][
                      cacheDataIdx
                    ].xvalues;
                  }
                }
              }
            }
            try {
              const idStr = `${item.id}`;
              const tm =
                trackManagerState.current.tracks.find(
                  (t: any) => `${t.id}` === idStr,
                ) || null;
              let currentOptions: any = {};
              if (
                trackManagerState.current.globalConfig &&
                trackManagerState.current.globalConfig[idStr]
              ) {
                currentOptions =
                  trackManagerState.current.globalConfig[idStr].configOptions ||
                  {};
              } else if (tm) {
                currentOptions = {
                  ...(trackOptionMap[tm.type]
                    ? trackOptionMap[`${tm.type}`].defaultOptions
                    : {}),
                  ...(tm.options || {}),
                };
              }

              const merged = { ...currentOptions, ...newSelected[idStr] };

              updateGlobalTrackConfig({
                configOptions: merged,
                trackModel: tm,
                id: idStr,
                trackIdx: trackManagerState.current.tracks.findIndex(
                  (t: any) => `${t.id}` === idStr,
                ),
              });
            } catch (e) {}
          }
        }
      });
    }

    const bpCoordStart = trackManagerState.current.viewRegion._startBase
      ? trackManagerState.current.viewRegion._startBase
      : leftStartCoord.current;
    const bpCoordEnd = trackManagerState.current.viewRegion._endBase
      ? trackManagerState.current.viewRegion._endBase
      : rightStartCoord.current + bpRegionSize.current;
    const tempViewWindowConfig =
      viewWindowConfigData.current !== null
        ? _.cloneDeep(viewWindowConfigData.current)
        : {
            viewWindow: new OpenInterval(
              windowWidthRef.current,
              windowWidthRef.current * 2,
            ),
            groupScale: null,
            dataIdx: dataIdx.current,
            contextNavCoord: { start: bpCoordStart, end: bpCoordEnd },
          };

    if (key === "normalization" || key === "binSize") {
      queueRegionToFetch(dataIdx.current);
    } else if (key !== "legendFontColor" && key !== "label") {
      tempViewWindowConfig["tracksToDrawId"] = newSelected;

      if (reCalcAgg.has(key) || groupChange) {
        aggViewWindowData(
          tempViewWindowConfig.viewWindow,
          dataIdx.current,
          tempViewWindowConfig["tracksToDrawId"],
          false,
        );
      }
      const curTrackToDrawId = tempViewWindowConfig["tracksToDrawId"] || {};

      if (Object.keys(curTrackToDrawId).length > 0) {
        setViewWindowConfigChange({
          curDataIdx: dataIdx.current,
          viewWindow: tempViewWindowConfig.viewWindow,
          groupScale:
            globalTrackState.current.trackStates[dataIdx.current].trackState[
              "groupScale"
            ],
          trackToDrawId: curTrackToDrawId,
        });
      }
    }

    onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
  }

  function renderTrackSpecificConfigMenu(
    x: number,
    y: number,
    trackId: string,
    viewportX: number,
    viewportY: number,
  ) {
    configMenuPos.current = { left: x, top: y, viewportX, viewportY };

    setConfigMenu(createConfigMenuData(trackId));
  }
  function handleShiftSelect(e: any, trackDetails: any) {
    if (e.shiftKey) {
      const trackId = trackDetails;
      let isSelected;

      if (selectedTracks.current[trackId] === "") {
        isSelected = false;
      } else {
        isSelected = true;
      }

      if (!isSelected) {
        delete selectedTracks.current[trackId];
      } else {
        selectedTracks.current[trackId] = "";
      }

      const newTracks = trackManagerState.current.tracks.map((trackModel) => {
        if (trackModel.id in selectedTracks.current) {
          return new TrackModel({
            ...trackModel,
            isSelected: true,
          });
        } else {
          return new TrackModel({
            ...trackModel,
            isSelected: false,
          });
        }
      });
      trackManagerState.current.tracks = newTracks;

      if (initialLoad.current) {
        const updatedComponents = trackComponents.map((component) => ({
          ...component,
          trackModel:
            newTracks.find((t) => t.id === component.trackModel.id) ||
            component.trackModel,
        }));
        setTrackComponents(updatedComponents);
      }

      onTracksChange(newTracks);

      if (configMenu && Object.keys(selectedTracks.current).length > 0) {
        renderTrackSpecificConfigMenu(
          e.pageX,
          e.pageY,
          trackId,
          e.clientX,
          e.clientY,
        );
      } else {
        setConfigMenu(null);
      }
    } else {
      const trackId = trackDetails;

      if (
        trackId &&
        Object.keys(selectedTracks.current).length > 0 &&
        !(trackId in selectedTracks.current)
      ) {
        onTrackUnSelect();
        onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
        setConfigMenu(null);
      }
    }
  }
  function handleRightClick(e: any, trackDetails: any) {
    e.preventDefault();

    if (trackDetails.trackModel.id in selectedTracks.current) {
      renderTrackSpecificConfigMenu(
        e.pageX,
        e.pageY,
        trackDetails.trackModel.id,
        e.clientX,
        e.clientY,
      );
    } else {
      onTrackUnSelect();

      const newTracks = trackManagerState.current.tracks.map((trackModel) => {
        if (trackModel.id === trackDetails.trackModel.id) {
          return new TrackModel({
            ...trackModel,
            isSelected: true,
          });
        }
        return trackModel;
      });

      trackManagerState.current.tracks = newTracks;

      if (initialLoad.current) {
        const updatedComponents = trackComponents.map((component) => ({
          ...component,
          trackModel:
            newTracks.find((t) => t.id === component.trackModel.id) ||
            component.trackModel,
        }));
        setTrackComponents(updatedComponents);
      }

      selectedTracks.current[`${trackDetails.trackModel.id}`] = "";

      onTracksChange(newTracks);
      renderTrackSpecificConfigMenu(
        e.pageX,
        e.pageY,
        trackDetails.trackModel.id,
        e.clientX,
        e.clientY,
      );
    }
  }

  const onConfigMenuClose = useCallback(() => {
    setConfigMenu(null);
  }, []);

  const onTrackUnSelect = useCallback(() => {
    if (Object.keys(selectedTracks.current).length !== 0) {
      /* New track objects, not the old ones changed in place: a track's
         component and its legend compare their trackModel by reference
         (TrackFactory's memo, TrackLegend a PureComponent), so a change in
         place was never drawn and the legend stayed yellow after a click
         outside or on another track (the user, 2026-12-08: "clicking
         outside to deselects, the tracklegend still stays yellow"). The
         tracks the callers give back (onTracksChange) then differ from the
         components' in isSelected, and the components take them up. */
      trackManagerState.current.tracks = trackManagerState.current.tracks.map(
        (trackModel: TrackModel) =>
          trackModel.isSelected
            ? new TrackModel({ ...trackModel, isSelected: false })
            : trackModel,
      );

      selectedTracks.current = {};
    }

    activeColorSelection.current = null;
  }, [onTracksChange]);

  const handleDelete = useCallback(
    (idArr: Array<any>) => {
      const tempTracks: Array<TrackModel> = [];
      for (let i = 0; i < trackManagerState.current.tracks.length; i++) {
        const track = trackManagerState.current.tracks[i];
        if (!idArr.includes(String(track.id))) {
          const tmpTrack = _.cloneDeep(track);
          tmpTrack["changeConfigInitial"] = true;
          tempTracks.push(tmpTrack);
        }
      }
      trackManagerState.current.tracks = tempTracks;

      for (const id of idArr) {
        if (id in selectedTracks.current) {
          delete selectedTracks.current[id];
        }
      }
      onTracksChange(_.cloneDeep(trackManagerState.current.tracks));

      if (idArr.length > 0) {
        onConfigMenuClose();
      }
    },
    [onTracksChange, onConfigMenuClose],
  );

  function handleAdd(tracks: Array<any>, trackType) {
    let newTrack: TrackModel | null = null;
    if (trackType === "matplot") {
      newTrack = new TrackModel({
        id: generateUUID(),
        type: "matplot",
        name: "matplot wrap",
        tracks,
      });
    }

    if (newTrack) {
      trackManagerState.current.tracks = [
        ...trackManagerState.current.tracks,
        newTrack,
      ];

      onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
      onConfigMenuClose();
    }
  }
  // MARK: RegionTrackState
  // FUNCTION TO FETCH DATA AND CHANGE STATE TO INDICATE THERE ARE NEW DATA AFTER GETTING NAV COORD TELLING THE each TRACK
  // COMPONENTS TO UPDATE AND DRAW WITH THE NEW DATA
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________

  async function createRegionTrackState(
    initial: number = 0,
    trackSide: string,
    viewWindow: OpenInterval,
  ) {
    // chr7:154586411-chr8:2287416
    if (!curGenomeConfig.current) {
      return;
    }
    let curFetchRegionNav;
    let genomicLoci: Array<ChromosomeInterval> = [];
    let initBpLoci: Array<any> = [];
    let initExpandBpLoci: Array<any> = [];
    let newVisData;
    let regionExpandLoci;
    let regionLoci: Array<any>;

    if (initial === 1) {
      initExpandBpLoci = [
        { start: minBp.current - bpRegionSize.current * 2, end: maxBp.current },
        {
          start: minBp.current - bpRegionSize.current,
          end: maxBp.current + bpRegionSize.current,
        },
        { start: minBp.current, end: maxBp.current + bpRegionSize.current * 2 },
      ];

      initBpLoci.push({
        start: minBp.current - bpRegionSize.current,
        end: minBp.current,
      });
      initBpLoci.push({
        start: maxBp.current - bpRegionSize.current,
        end: maxBp.current,
      });
      initBpLoci.push({
        start: maxBp.current,
        end: maxBp.current + bpRegionSize.current,
      });

      startingBpArr.current = [
        minBp.current - bpRegionSize.current,
        minBp.current,
        minBp.current + bpRegionSize.current,
      ];

      curFetchRegionNav = new DisplayedRegionModel(
        curGenomeConfig.current.navContext,
        minBp.current,
        maxBp.current,
      );

      const curVisRegion = new DisplayedRegionModel(
        curGenomeConfig.current.navContext,
        minBp.current - bpRegionSize.current,
        maxBp.current + bpRegionSize.current,
      );

      const pixelsPerBase =
        windowWidthRef.current / curFetchRegionNav.getWidth();
      const expandedWidth = curVisRegion.getWidth() * pixelsPerBase;

      const originalContextInterval = curFetchRegionNav.getContextCoordinates();
      const expandedContextInterval = curVisRegion.getContextCoordinates();

      const leftBaseDiff =
        originalContextInterval.start - expandedContextInterval.start;
      const rightBaseDiff =
        expandedContextInterval.end - originalContextInterval.end;

      const leftExtraPixels = leftBaseDiff * pixelsPerBase;
      const rightExtraPixels = rightBaseDiff * pixelsPerBase;

      newVisData = {
        visWidth:
          selectedRegionSet &&
          bpRegionSize.current ===
            curGenomeConfig.current.navContext._totalBases
            ? expandedWidth - rightExtraPixels
            : expandedWidth,
        visRegion: curVisRegion,
        viewWindow:
          selectedRegionSet &&
          bpRegionSize.current ===
            curGenomeConfig.current.navContext._totalBases
            ? new OpenInterval(0, expandedWidth - rightExtraPixels)
            : new OpenInterval(
                leftExtraPixels,
                expandedWidth - rightExtraPixels,
              ),
        viewWindowRegion: curFetchRegionNav,
      };

      let expandedGenomeFeatureSegment: Array<FeatureSegment> =
        curGenomeConfig.current.navContext.getFeaturesInInterval(
          minBp.current - bpRegionSize.current,
          maxBp.current + bpRegionSize.current,
        );

      regionExpandLoci = expandedGenomeFeatureSegment.map((item, _index) =>
        item.getLocus(),
      );
      minBp.current = minBp.current - bpRegionSize.current * 2;
      maxBp.current = maxBp.current + bpRegionSize.current * 2;

      regionLoci = bpNavToGenNav(initBpLoci, curGenomeConfig.current);
    } else {
      if (trackSide === "right") {
        curFetchRegionNav = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          maxBp.current - bpRegionSize.current,
          maxBp.current,
        );
        let genomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            maxBp.current - bpRegionSize.current,
            maxBp.current,
          );

        genomicLoci = genomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );
        let regionGenomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            maxBp.current - bpRegionSize.current * 2,
            maxBp.current - bpRegionSize.current,
          );
        let regionNav = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          maxBp.current - bpRegionSize.current * 2,
          maxBp.current - bpRegionSize.current,
        );
        regionLoci = regionGenomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );

        const curVisRegion = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          maxBp.current - bpRegionSize.current * 3,
          maxBp.current,
        );

        const pixelsPerBase = windowWidthRef.current / regionNav.getWidth();
        const expandedWidth = curVisRegion.getWidth() * pixelsPerBase;

        const originalContextInterval = regionNav.getContextCoordinates();
        const expandedContextInterval = curVisRegion.getContextCoordinates();

        const leftBaseDiff =
          originalContextInterval.start - expandedContextInterval.start;
        const rightBaseDiff =
          expandedContextInterval.end - originalContextInterval.end;

        const leftExtraPixels = leftBaseDiff * pixelsPerBase;
        const rightExtraPixels = rightBaseDiff * pixelsPerBase;

        newVisData = {
          visWidth:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? rightExtraPixels
              : expandedWidth,
          visRegion: curVisRegion,
          viewWindow:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? new OpenInterval(0, rightExtraPixels)
              : new OpenInterval(
                  leftExtraPixels,
                  expandedWidth - rightExtraPixels,
                ),
          viewWindowRegion: regionNav,
        };

        let expandedGenomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            maxBp.current - bpRegionSize.current * 3,
            maxBp.current,
          );

        regionExpandLoci = expandedGenomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );
        startingBpArr.current.push(maxBp.current - bpRegionSize.current);
        maxBp.current = maxBp.current + bpRegionSize.current;
      } else {
        curFetchRegionNav = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          minBp.current,
          minBp.current + bpRegionSize.current,
        );
        let genomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            minBp.current,
            minBp.current + bpRegionSize.current,
          );

        genomicLoci = genomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );
        let regionGenomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            minBp.current + bpRegionSize.current,
            minBp.current + bpRegionSize.current * 2,
          );
        let regionNav = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          minBp.current + bpRegionSize.current,
          minBp.current + bpRegionSize.current * 2,
        );
        regionLoci = regionGenomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );

        const curVisRegion = new DisplayedRegionModel(
          curGenomeConfig.current.navContext,
          minBp.current,
          minBp.current + bpRegionSize.current * 3,
        );

        const pixelsPerBase = windowWidthRef.current / regionNav.getWidth();
        const expandedWidth = curVisRegion.getWidth() * pixelsPerBase;

        const originalContextInterval = regionNav.getContextCoordinates();
        const expandedContextInterval = curVisRegion.getContextCoordinates();

        const leftBaseDiff =
          originalContextInterval.start - expandedContextInterval.start;

        const rightBaseDiff =
          expandedContextInterval.end - originalContextInterval.end;

        const leftExtraPixels = leftBaseDiff * pixelsPerBase;
        const rightExtraPixels = rightBaseDiff * pixelsPerBase;

        newVisData = {
          visWidth:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? rightExtraPixels
              : expandedWidth,
          visRegion: curVisRegion,
          viewWindow:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? new OpenInterval(0, rightExtraPixels)
              : new OpenInterval(
                  leftExtraPixels,
                  expandedWidth - rightExtraPixels,
                ),
          viewWindowRegion: regionNav,
        };

        let expandedGenomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            minBp.current,
            minBp.current + bpRegionSize.current * 3,
          );

        regionExpandLoci = expandedGenomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );
        startingBpArr.current.unshift(minBp.current);
        minBp.current = minBp.current - bpRegionSize.current;
      }
    }
    // AFTER Creating the new nav CACHE THE NAV OF THE VISISTED REGION
    let genomicFetchCoord: { [key: string]: any } = {};
    genomicFetchCoord[`${curGenomeConfig.current.genome.getName()}`] = {
      genomicLoci,
      regionExpandLoci: initExpandBpLoci[1],
    };
    genomicFetchCoord[`${curGenomeConfig.current.genome.getName()}`][
      "primaryVisData"
    ] = newVisData;

    let curDragX = getDragX();

    let newTrackState = {
      primaryGenName: curGenomeConfig.current.genome.getName(),
      initial: initial,
      side: trackSide,
      xDist: curDragX,
      genomicFetchCoord: genomicFetchCoord,
      regionLoci: regionLoci,
      visData: newVisData,
      regionExpandLoci: regionExpandLoci,
      viewWindow: viewWindow,
      initVisData: initial
        ? initExpandBpLoci.map((item, index) => {
            const regionNav = new DisplayedRegionModel(
              curGenomeConfig.current?.navContext,
              initBpLoci[index].start,
              initBpLoci[index].end,
            );
            const curVisRegion = new DisplayedRegionModel(
              curGenomeConfig.current?.navContext,
              item.start,
              item.end,
            );

            const pixelsPerBase = windowWidthRef.current / regionNav.getWidth();
            const expandedWidth = curVisRegion.getWidth() * pixelsPerBase;

            const originalContextInterval = regionNav.getContextCoordinates();
            const expandedContextInterval =
              curVisRegion.getContextCoordinates();

            const leftBaseDiff =
              originalContextInterval.start - expandedContextInterval.start;
            const rightBaseDiff =
              expandedContextInterval.end - originalContextInterval.end;

            const leftExtraPixels = leftBaseDiff * pixelsPerBase;
            const rightExtraPixels = rightBaseDiff * pixelsPerBase;

            return {
              visWidth:
                selectedRegionSet &&
                bpRegionSize.current ===
                  curGenomeConfig.current?.navContext._totalBases
                  ? expandedWidth - rightExtraPixels
                  : expandedWidth,
              visRegion: curVisRegion,
              viewWindow: new OpenInterval(
                leftExtraPixels,
                expandedWidth - rightExtraPixels,
              ),
              viewWindowRegion: regionNav,
            };
          })
        : "",
    };

    trackGlobalState({
      trackState: newTrackState,
      globalTrackState: globalTrackState,
    });
  }

  // MARK: onmessInfin
  const createInfiniteOnMessage = async (
    event: MessageEvent | { [key: string]: any },
  ) => {
    await Promise.all(
      event.data.map(async (dataItem: any) => {
        const trackToDrawId: { [key: string]: any } = dataItem.trackToDrawId
          ? dataItem.trackToDrawId
          : {};
        const regionDrawIdx = dataItem.trackDataIdx;
        if (globalTrackState.current.trackStates[regionDrawIdx] === undefined) {
          return Promise.resolve();
        }
        const curTrackState = {
          ...globalTrackState.current.trackStates[regionDrawIdx].trackState,
          primaryGenName: curGenomeConfig.current?.genome.getName(),
        };

        await Promise.all(
          dataItem.fetchResults.map(
            async (item: {
              id: any;
              name: string;
              result: any;
              metadata: any;
              trackModel: any;
              curFetchNav: any;
              fileInfos: any;
              errorType: any;
            }) => {
              trackToDrawId[`${item.id}`] = "";
              await createCache({
                trackState: curTrackState,
                result: item.result,
                id: item.id,
                trackType: item.trackModel.type
                  ? item.trackModel.type
                  : item.name
                    ? item.name
                    : "",
                metadata: item.metadata,
                trackModel: item.trackModel,
                curFetchNav: item.name === "bam" ? item.curFetchNav : "",
                missingIdx: dataItem.missingIdx,
                trackDataIdx: dataItem.trackDataIdx,
                fileInfos: item.fileInfos,
                errorType: item.errorType,
              });
            },
          ),
        ).then(() => {
          if (dataItem.trackDataIdx === dataIdx.current) {
            const currentDataIdx = dataIdx.current;
            const idxArr = [
              currentDataIdx - 1,
              currentDataIdx,
              currentDataIdx + 1,
            ];

            const cacheKeysWithData: { [key: string]: boolean } = {};

            for (let trackToDrawKey in trackToDrawId) {
              const cache = trackManagerState.current.caches[trackToDrawKey];

              if (cache) {
                if (cache["error"]) {
                  cacheKeysWithData[trackToDrawKey] = false;
                } else if (
                  useFineModeNav.current ||
                  cache.useExpandedLoci ||
                  !cache.usePrimaryNav
                ) {
                  // For fine mode or expanded loci, only check current index

                  if (
                    (cache[currentDataIdx] &&
                      cache[currentDataIdx]["dataCache"]) ||
                    !cache.usePrimaryNav
                  ) {
                    cacheKeysWithData[trackToDrawKey] = false;
                  }
                } else {
                  //  normal mode check all three indices
                  let hasAllRegionData = true;
                  for (let idx of idxArr) {
                    if (!cache[idx] || !cache[idx].dataCache) {
                      hasAllRegionData = false;
                      break;
                    }
                  }
                  if (hasAllRegionData) {
                    cacheKeysWithData[trackToDrawKey] = false;
                  }
                }
              }
            }

            // if we have valid cached data

            if (Object.keys(cacheKeysWithData).length > 0) {
              if (completedFetchedRegion.current.key !== currentDataIdx) {
                completedFetchedRegion.current.key = currentDataIdx;
                completedFetchedRegion.current.done = {};
                completedFetchedRegion.current.groups = {};
              }

              checkDrawData({
                trackDataIdx: dataItem.trackDataIdx,
                initial: dataItem.initial,
                trackToDrawId: cacheKeysWithData,
                missingIdx: dataItem.missingIdx,
                curDataIdx: dataItem.trackDataIdx,
              });
            }
          }
        });
      }),
    )
      .then(() => {
        const workers = infiniteScrollWorkers.current?.worker;
        if (workers) {
          const workerIdx = event.data[0]?._workerIdx;
          if (workerIdx !== undefined && workers[workerIdx]) {
            workers[workerIdx].processingCount = Math.max(
              0,
              workers[workerIdx].processingCount - 1,
            );
          }
        }
        if (messageQueue.current.length === 0) {
          setMessageData({});
          return;
        }
      })
      .catch((error) => {
        console.error("Error in createInfiniteOnMessage:", error);

        const workers = infiniteScrollWorkers.current?.worker;
        if (workers) {
          const workerIdx = event.data[0]?._workerIdx;
          if (workerIdx !== undefined && workers[workerIdx]) {
            workers[workerIdx].processingCount = Math.max(
              0,
              workers[workerIdx].processingCount - 1,
            );
          }
        }
      });
  };

  //MARK: onmessGenAl;

  const createGenomeAlignOnMessage = (
    event: MessageEvent | { [key: string]: any },
  ) => {
    const regionDrawIdx = event.data.navData.trackDataIdx;

    const curTrackState = {
      ...globalTrackState.current.trackStates[regionDrawIdx].trackState,
      primaryGenName: curGenomeConfig.current?.genome.getName(),
      ...event.data.navData,
    };
    const fetchNewRegion = event.data.navData.fetchNewRegion;
    const fetchedDragX = event.data.navData.dragX;

    Promise.all(
      Object.values(event.data.fetchResults).map((item: any) =>
        createCache({
          trackState: curTrackState,
          result: item.records,
          id: item.id,
          trackType: item.trackModel.type,
          metadata: item.metadata,
          trackModel: item.trackModel,
          curFetchNav: item.name === "bam" ? item.curFetchNav : "",
          missingIdx: curTrackState.missingIdx,
          trackDataIdx: event.data.navData.trackDataIdx,
          queryGenome: item.query,
          errorType: item.errorType,
        }),
      ),
    )
      .then(() => {
        try {
          globalTrackState.current.trackStates[
            curTrackState.missingIdx
              ? curTrackState.missingIdx
              : curTrackState.trackDataIdx
          ].trackState["startWindow"] =
            event.data.navData.regionSetStartBp !== 0
              ? curTrackState.genomicFetchCoord[
                  curGenomeConfig.current?.genome.getName()
                ].primaryVisData.viewWindow.start
              : 0;

          globalTrackState.current.trackStates[
            curTrackState.missingIdx
              ? curTrackState.missingIdx
              : curTrackState.trackDataIdx
          ].trackState.genomicFetchCoord = curTrackState.genomicFetchCoord;
          globalTrackState.current.trackStates[
            curTrackState.missingIdx
              ? curTrackState.missingIdx
              : curTrackState.trackDataIdx
          ].trackState["visWidth"] =
            curTrackState.genomicFetchCoord[
              curGenomeConfig.current?.genome.getName()
            ].primaryVisData.visWidth;

          if (isInteger(curTrackState.missingIdx)) {
            const trackToDrawId: { [key: string]: any } = {};
            for (const track of trackManagerState.current.tracks) {
              if (isLayoutTrackType(track.type)) {
                trackToDrawId[track.id] = false;
              }
            }

            if (curTrackState.fetchAfterGenAlignTracks.length > 0) {
              for (const dataForFetch of curTrackState.fetchAfterGenAlignTracks) {
                dataForFetch["genomicFetchCoord"] =
                  curTrackState.genomicFetchCoord;
              }
              if (
                completedFetchedRegion.current.key !==
                curTrackState.trackDataIdx
              ) {
                completedFetchedRegion.current.key = curTrackState.trackDataIdx;
                completedFetchedRegion.current.done = {};
                completedFetchedRegion.current.groups = {};
              }
              if (
                fetchNewRegion ||
                (scrollPanEnabled
                  ? Math.abs(fetchedDragX - getDragX()) < 1
                  : fetchedDragX === dragX.current)
              ) {
                checkDrawData({
                  curDataIdx: curTrackState.trackDataIdx,
                  isInitial: undefined,
                  trackToDrawId,
                  missingIdx: curTrackState.missingIdx,
                  trackDataIdx: curTrackState.trackDataIdx,
                });

                enqueueMessage(curTrackState.fetchAfterGenAlignTracks);
              } else {
                // The view moved while the alignment was being fetched, so this
                // batch is abandoned. Hand back the in-flight markers it is
                // holding, otherwise those regions read as "already has data"
                // and are never re-requested.
                releaseInFlightMarkers(curTrackState.fetchAfterGenAlignTracks);
              }
            } else {
              /* Nothing else to fetch: every other track has this band
                 already - a pangenome band queried again on coming back to
                 it, which this manager does not keep (see
                 queueRegionToFetch) - so all of them draw now, as after a
                 relayout. Asked of the graph alone, the rest were never
                 drawn and the band stayed at "Loading View". */
              if (hasPangenome.current) {
                for (const track of trackManagerState.current.tracks) {
                  trackToDrawId[`${track.id}`] = false;
                }
                completedFetchedRegion.current.key = curTrackState.trackDataIdx;
                completedFetchedRegion.current.done = {};
                completedFetchedRegion.current.groups = {};
              }
              checkDrawData({
                curDataIdx: curTrackState.trackDataIdx,
                isInitial: 0,
                trackToDrawId,
                missingIdx: curTrackState.missingIdx,
                trackDataIdx: curTrackState.trackDataIdx,
              });
            }
          }
          // else {
          //   enqueueMessage(curTrackState.fetchAfterGenAlignTracks);
          // }

          processGenomeAlignQueue();
        } catch (error) {
          if (
            completedFetchedRegion.current.key !== curTrackState.trackDataIdx
          ) {
            completedFetchedRegion.current.key = curTrackState.trackDataIdx;
            completedFetchedRegion.current.done = {};
            completedFetchedRegion.current.groups = {};
          }
          const trackToDrawId: { [key: string]: any } = {};
          for (const key in trackManagerState.current.caches) {
            if (
              isLayoutTrackType(
                trackManagerState.current.caches[key].trackType,
              ) &&
              trackManagerState.current.caches[key].error
            ) {
              trackToDrawId[key] = false;
            }
          }

          if (curTrackState.fetchAfterGenAlignTracks.length > 0) {
            curTrackState["genomicFetchCoord"] = null;

            enqueueMessage(curTrackState.fetchAfterGenAlignTracks);
          }
          checkDrawData({
            curDataIdx: curTrackState.trackDataIdx,
            isInitial: 0,
            trackToDrawId,
            missingIdx: curTrackState.missingIdx,
            trackDataIdx: curTrackState.trackDataIdx,
          });
        }
      })
      .catch((error) => {
        console.error("Error in createGenomeAlignOnMessage:", error);
        if (completedFetchedRegion.current.key !== curTrackState.trackDataIdx) {
          completedFetchedRegion.current.key = curTrackState.trackDataIdx;
          completedFetchedRegion.current.done = {};
          completedFetchedRegion.current.groups = {};
        }
        const trackToDrawId: { [key: string]: any } = {};
        for (const key in trackManagerState.current.caches) {
          if (
            trackManagerState.current.caches[key].trackType === "genomealign" &&
            trackManagerState.current.caches[key].error
          ) {
            trackToDrawId[key] = false;
          }
        }

        if (curTrackState.fetchAfterGenAlignTracks.length > 0) {
          curTrackState["genomicFetchCoord"] = null;

          enqueueMessage(curTrackState.fetchAfterGenAlignTracks);
        }
        checkDrawData({
          curDataIdx: curTrackState.trackDataIdx,
          isInitial: 0,
          trackToDrawId,
          missingIdx: curTrackState.missingIdx,
        });
      });
  };
  // MARK: queueRegion

  function queueRegionToFetch(regionIdx: number) {
    if (!curGenomeConfig.current) {
      return;
    }
    /* The pangenome's bands are not cached here: a band arrived at is
       queried again, and the gbz worker's block cache serves the bytes it
       read before (see fileVfs.ts) - one window right of a band at
       chr14:54.81 Mb asked the hosted file for 64 KB of its 23 kb. Only
       the band being left is held, as what is on screen until the new one
       is drawn; the rest are dropped, so a session's bands are not kept
       twice, as records here and as blocks there. */
    if (hasPangenome.current && pangenomeBand.current !== regionIdx) {
      const leaving = pangenomeBand.current;
      for (const curTrackCache of Object.values(
        trackManagerState.current.caches,
      ) as any[]) {
        if (curTrackCache?.trackType !== PANGENOME_TRACK_TYPE) continue;
        for (const idx in curTrackCache) {
          if (!isInteger(idx) || Number(idx) === leaving) continue;
          if (curTrackCache[idx] && "dataCache" in curTrackCache[idx]) {
            delete curTrackCache[idx].dataCache;
          }
        }
      }
      pangenomeBand.current = regionIdx;
    }
    const trackToDrawId: { [key: string]: any } = {};

    let needToFetch = false;
    const curIdx = regionIdx;
    const idxArr = [regionIdx - 1, regionIdx, regionIdx + 1];

    let needToFetchGenAlign = false;

    for (const [key, curTrackCache] of Object.entries(
      trackManagerState.current.caches,
    ) as [string, any][]) {
      let hasAllRegionData = true;

      for (const idx of idxArr) {
        if (!(idx in curTrackCache)) {
          if (
            (curTrackCache.useExpandedLoci || !curTrackCache.usePrimaryNav) &&
            idx !== curIdx
          ) {
          } else {
            trackManagerState.current.caches[key][idx] = {};
          }
        }

        if (idx in curTrackCache) {
          if (
            (curTrackCache.useExpandedLoci || !curTrackCache.usePrimaryNav) &&
            idx !== curIdx
          ) {
            continue;
          }

          const isGenomeAlignTrack = isLayoutTrackType(curTrackCache.trackType);

          const dataCacheKeyMissing =
            !("dataCache" in curTrackCache[idx]) ||
            ((isGenomeAlignTrack || !curTrackCache.usePrimaryNav) &&
              !useFineModeNav.current);

          if (curIdx === idx && isGenomeAlignTrack && dataCacheKeyMissing) {
            needToFetchGenAlign = true;
            hasAllRegionData = false;
            needToFetch = true;
          } else if (dataCacheKeyMissing) {
            hasAllRegionData = false;
            needToFetch = true;
          }
        }
      }

      if (hasAllRegionData) {
        trackToDrawId[key] = false;
      }
    }

    if (needToFetch) {
      const dataToFetchArr: Array<any> = [];
      for (const curDataIdx of idxArr) {
        let trackToFetch: Array<TrackModel> = [];
        let trackState =
          curDataIdx in globalTrackState.current.trackStates
            ? globalTrackState.current.trackStates[curDataIdx]?.trackState
            : "";

        for (const key in trackManagerState.current.caches) {
          const curTrackCache = trackManagerState.current.caches[key];

          if (
            ((curTrackCache.useExpandedLoci || !curTrackCache.usePrimaryNav) &&
              curDataIdx !== curIdx) ||
            isLayoutTrackType(curTrackCache.trackType)
          ) {
            continue;
          }

          if (
            curDataIdx in curTrackCache &&
            (!("dataCache" in curTrackCache[curDataIdx]) ||
              (!curTrackCache.usePrimaryNav && !useFineModeNav.current))
          ) {
            let curTrackModel: any = trackManagerState.current.tracks.find(
              (trackModel: any) =>
                trackModel.id === Number(key) || trackModel.id === key,
            );

            if (curTrackModel) {
              trackManagerState.current.caches[key][curDataIdx]["dataCache"] =
                null;
              const tempTrackModel = _.cloneDeep(curTrackModel);
              tempTrackModel["error"] = curTrackCache.error;

              tempTrackModel["shouldPlaceRegion"] =
                curTrackCache.firstLoad &&
                curTrackCache.usePrimaryNav &&
                !curTrackCache.useExpandedLoci;

              if (
                tempTrackModel["shouldPlaceRegion"] &&
                curDataIdx !== curIdx
              ) {
                continue;
              }

              trackToFetch.push(tempTrackModel);
            }
          }
        }

        if (trackToFetch.length > 0) {
          const genName = curGenomeConfig.current.genome.getName();
          dataToFetchArr.push({
            primaryGenName: genName,
            trackModelArr: trackToFetch,
            visData: trackState.visData
              ? trackState.visData
              : trackState.genomicFetchCoord
                ? trackState.genomicFetchCoord[`${genName}`].primaryVisData
                : "",
            genomicLoci: trackState.regionLoci,
            visRegion: trackState.visRegion
              ? trackState.visRegion
              : trackState.genomicFetchCoord
                ? trackState.genomicFetchCoord[`${genName}`].primaryVisData
                    .visRegion
                : "",
            regionExpandLoci: trackState.regionExpandLoci,
            useFineModeNav: useFineModeNav.current,
            windowWidth: windowWidthRef.current,
            bpRegionSize: bpRegionSize.current,
            trackDataIdx: curIdx,
            missingIdx: curDataIdx,
            genomicFetchCoord: trackState?.genomicFetchCoord,
          });
        }
      }

      for (const key in trackManagerState.current.caches) {
        trackManagerState.current.caches[key]["firstLoad"] = false;
      }

      if (hasGenomeAlign.current && needToFetchGenAlign) {
        const genomeAlignTracks = trackManagerState.current.tracks.filter(
          (items, _index) => {
            return isLayoutTrackType(items.type);
          },
        );

        // MARK: addGenAlign
        const curTrackState =
          globalTrackState.current.trackStates[curIdx].trackState;

        let genomeFeatureSegment: Array<FeatureSegment> =
          curGenomeConfig.current.navContext.getFeaturesInInterval(
            bpX.current,
            bpX.current + bpRegionSize.current,
          );

        const regionLoci = genomeFeatureSegment.map((item, _index) =>
          item.getLocus(),
        );

        enqueueGenomeAlignMessage({
          trackToFetch: genomeAlignTracks,
          visData: curTrackState.visData,
          genomicLoci: curTrackState.regionLoci,
          viewWindowGenomicLoci: regionLoci,
          primaryGenName: curGenomeConfig.current.genome.getName(),
          trackModelArr: genomeAlignTracks,
          regionExpandLoci: curTrackState.regionExpandLoci,
          useFineModeNav: useFineModeNav.current,
          windowWidth: windowWidthRef.current,
          bpRegionSize: bpRegionSize.current,
          fetchAfterGenAlignTracks: dataToFetchArr,
          trackDataIdx: curIdx,
          missingIdx: curIdx,
          fetchNewRegion: true,
        });
      } else {
        enqueueMessage(dataToFetchArr);
      }
    }

    if (
      Object.keys(trackToDrawId).length > 0 &&
      (!needToFetchGenAlign ||
        (hasGenomeAlign.current && !useFineModeNav.current)) &&
      !initialLoad.current
    ) {
      if (dataIdx.current !== completedFetchedRegion.current.key) {
        completedFetchedRegion.current.key = dataIdx.current;
        completedFetchedRegion.current.done = {};
        completedFetchedRegion.current.groups = {};

        checkDrawData({
          curDataIdx: dataIdx.current,
          isInitial: 0,
          trackToDrawId: { ...trackToDrawId },
        });
      }
    }
  }
  // create a useRef object, that keep track of the current dataidx most current view
  // if data Idx from new fetch is diff then, go back to empty object.
  // each track that gets finish get put into the useref
  // setDrawData of the current tracks id that has data ready so {'id': true, 'id2:false}:,
  // check in trackfactory if the track is already drawn  bhy checking the object if its null, nulll means when
  // another track updates and the current track is already drawn we ignore it .

  // MARK: checkDrawData

  function isMemoryOver2GB(): boolean {
    const memory = (performance as any).memory;
    if (!memory) return false; // Not supported (non-Chromium browsers)

    const usedMB = memory.usedJSHeapSize / (1024 * 1024);
    return usedMB > 2500;
  }
  /** Whether every track has what it draws for band `idx`: the band
      itself for one fetched whole, its three windows for the rest. */
  function bandHasAllData(idx: number) {
    for (const track of trackManagerState.current.tracks) {
      const cache = trackManagerState.current.caches[`${track.id}`];
      if (!cache || cache.error) continue;
      const needed =
        cache.useExpandedLoci || !cache.usePrimaryNav
          ? [idx]
          : [idx - 1, idx, idx + 1];
      if (!needed.every((i) => cache[i] && cache[i].dataCache)) return false;
    }
    return true;
  }

  /**
   * Every band already fetched, laid out again for the view now chosen, and
   * the one on screen drawn again: the graph's data and the other tracks'
   * stay as they are - only where each goes changes.
   */
  function relayoutPangenome() {
    if (!hasPangenome.current) return;
    const genomeName = curGenomeConfig.current?.genome.getName();
    const graphIds = trackManagerState.current.tracks
      .filter((track: any) => track.type === PANGENOME_TRACK_TYPE)
      .map((track: any) => `${track.id}`);
    for (const key in globalTrackState.current.trackStates) {
      const trackState = globalTrackState.current.trackStates[key]?.trackState;
      const primary = trackState?.genomicFetchCoord?.[genomeName];
      if (!primary || !trackState.visData) continue;
      const records = graphIds
        .map(
          (id: string) =>
            trackManagerState.current.caches[id]?.[key]?.dataCache,
        )
        .find(Boolean);
      if (!records) continue;
      const genomicFetchCoord = layoutPangenomeBand(
        records,
        {
          visData: trackState.visData,
          genomicLoci: primary.genomicLoci,
          regionExpandLoci: primary.regionExpandLoci,
          initGenomicLoci: primary.initGenomicLoci,
          primaryGenName: genomeName,
        },
        Object.keys(trackState.genomicFetchCoord).filter(
          (name) => name !== genomeName,
        ),
        pangenomeViewRef.current,
      );
      const primaryVisData = genomicFetchCoord[genomeName].primaryVisData;
      trackState.genomicFetchCoord = genomicFetchCoord;
      trackState.visWidth = primaryVisData.visWidth;
      if (trackState.startWindow) {
        trackState.startWindow = primaryVisData.viewWindow.start;
      }
    }
    const idx = dataIdx.current;
    const trackToDrawId: { [key: string]: any } = {};
    for (const track of trackManagerState.current.tracks) {
      trackToDrawId[`${track.id}`] = false;
    }
    completedFetchedRegion.current.key = idx;
    completedFetchedRegion.current.done = {};
    completedFetchedRegion.current.groups = {};
    checkDrawData({
      curDataIdx: idx,
      isInitial: 0,
      trackToDrawId,
      missingIdx: idx,
      trackDataIdx: idx,
    });
  }

  /** A track has committed its drawing of band `drawnIdx`: the handoff's
      scroll correction lands now, before the browser paints, with however
      far the pointer has moved since it was worked out. */
  function onBandDrawn(drawnIdx: number) {
    const pending = pendingReanchor.current;
    if (!pending || pending.dataIdx !== drawnIdx) return;
    /* Not under a dragging pointer: moving the scroll mid-drag let drag steps
       slip, and the picture fell behind the pointer and caught up. Kept for
       the release instead (handleMouseUp). */
    if (isDragging.current) return;
    pendingReanchor.current = null;
    clampScrollTo(pending.targetDragX + (getDragX() - pending.dragAt));
  }

  function flushPendingDraw() {
    const pending = pendingDrawRef.current;
    if (pending) {
      pendingDrawRef.current = null;
      checkDrawData(pending);
    }
  }
  function checkDrawData(newDrawData) {
    if (scrollPanEnabled && scrollFastRef.current && !initialLoad.current) {
      const prevPending = pendingDrawRef.current;
      if (
        prevPending &&
        prevPending.trackToDrawId &&
        newDrawData &&
        newDrawData.trackToDrawId
      ) {
        pendingDrawRef.current = {
          ...prevPending,
          ...newDrawData,
          trackToDrawId: {
            ...prevPending.trackToDrawId,
            ...newDrawData.trackToDrawId,
          },
        };
      } else {
        pendingDrawRef.current = newDrawData;
      }
      return;
    }
    if (
      hasPangenome.current &&
      newDrawData?.trackToDrawId &&
      newDrawData.curDataIdx !== shownBandIdx.current
    ) {
      const held = heldBandDraw.current;
      const merged =
        held && held.draw.curDataIdx === newDrawData.curDataIdx
          ? {
              ...held.draw,
              ...newDrawData,
              trackToDrawId: {
                ...held.draw.trackToDrawId,
                ...newDrawData.trackToDrawId,
              },
            }
          : newDrawData;
      if (held) clearTimeout(held.timer);
      heldBandDraw.current = null;
      if (!bandHasAllData(merged.curDataIdx) && !merged.bandWaited) {
        heldBandDraw.current = {
          draw: merged,
          timer: setTimeout(() => {
            const late = heldBandDraw.current;
            if (late && late.draw === merged) {
              heldBandDraw.current = null;
              checkDrawData({ ...merged, bandWaited: true });
            }
          }, BAND_WAIT_MS),
        };
        return;
      }
      shownBandIdx.current = merged.curDataIdx;
      newDrawData = merged;
    }
    if (isMemoryOver2GB()) {
      for (const key in trackManagerState.current.caches) {
        const curTrack = trackManagerState.current.caches[key];
        const cacheKeys = Object.keys(curTrack)
          .filter((k) => isInteger(k))
          .map(Number)
          .sort((a, b) => a - b);
        let minIdx, maxIdx;
        if (
          trackManagerState.current.caches?.[key]?.useExpandedLoci ||
          trackManagerState.current.caches?.[key]?.usePrimaryNav === false
        ) {
          minIdx = dataIdx.current - 1;
          maxIdx = dataIdx.current + 1;
        } else {
          minIdx = dataIdx.current - 2;
          maxIdx = dataIdx.current + 2;
        }

        for (const cacheDataIdx of cacheKeys) {
          if (cacheDataIdx < minIdx || cacheDataIdx > maxIdx) {
            if (
              "dataCache" in trackManagerState.current.caches[key][cacheDataIdx]
            ) {
              delete trackManagerState.current.caches[key][cacheDataIdx][
                "dataCache"
              ];
            }
          }
        }
      }
    }
    if (newDrawData && Object.keys(newDrawData.trackToDrawId).length > 0) {
      let curViewWindow;
      const genomeName = curGenomeConfig.current?.genome.getName();

      if (
        selectedRegionSet &&
        bpRegionSize.current === curGenomeConfig.current.navContext._totalBases
      ) {
        curViewWindow = new OpenInterval(0, windowWidthRef.current);
      } else if (
        useFineModeNav.current &&
        globalTrackState.current?.trackStates?.[newDrawData?.curDataIdx]
          ?.trackState?.genomicFetchCoord
      ) {
        let trackState = {
          ...globalTrackState.current.trackStates[newDrawData.curDataIdx]
            .trackState,
        };

        const primaryVisData =
          trackState.genomicFetchCoord[genomeName].primaryVisData;
        const startViewWindow = primaryVisData.viewWindow;

        if (
          globalTrackState.current.newRegionBpStart &&
          (newDrawData.curDataIdx - 1 ===
            globalTrackState.current?.newRegionLocus?.curDataIdx ||
            newDrawData?.curDataIdx + 1 ===
              globalTrackState.current?.newRegionLocus?.curDataIdx)
        ) {
          const curViewRegion = objToInstanceAlign(primaryVisData.visRegion);

          // use expanded region, all three views to calcculate the draw model, and full three region width.

          const drawModel = new LinearDrawingModel(
            curViewRegion,
            primaryVisData.visWidth,
          );
          const prevBpStart = Math.floor(
            globalTrackState.current.newRegionBpStart,
          );

          // recalcualte the actual windowView, because gaps in each region are different
          // so we use the actual genomic locus and bp to find the exact pixel in the new region
          const landedLocus = globalTrackState.current.newRegionLocus;
          let landedContextBase;
          if (landedLocus) {
            const [landedInterval] = curViewRegion
              .getNavigationContext()
              .convertGenomeIntervalToBases(
                new ChromosomeInterval(
                  landedLocus.chr,
                  landedLocus.start,
                  landedLocus.start + 1,
                ),
              );
            landedContextBase = landedInterval?.start;
            if (landedContextBase !== undefined && landedLocus.frac) {
              landedContextBase += landedLocus.frac;
            }
          }

          // Match what TrackFactory's viewWindowConfigChange path computes,
          // since that is the one already known to render correctly - it is why
          // the position only comes right once you scroll inside the region.
          // It does
          //     xDiff = cleanViewWindow.start - visData.viewWindow.start
          //     placed = primaryVisData.viewWindow.start + xDiff
          // i.e. a clean -> STRIP conversion. visData.viewWindow.start is the
          // clean inset stamped by createRegionTrackState; primaryVisData's is
          // the gap-inflated one. The renderer consumes strip frame, so the
          // first-load path has to produce strip frame too.
          // Where the landed coordinate actually sits in THIS region's strip.
          const stripX = drawModel.baseToX(
            landedContextBase !== undefined ? landedContextBase : prevBpStart,
          );
          /* The landed base, as far from the edge as it was in the band
             left behind: on it, unless the edge was in a gap. Kept on this
             band: a window from that place can run past its end. */
          const start = Math.min(
            Math.max(0, primaryVisData.visWidth - windowWidthRef.current),
            Math.max(0, stripX - (landedLocus?.pxFromEdge ?? 0)),
          );
          const end = start + windowWidthRef.current;
          curViewWindow = new OpenInterval(start, end);

          /* The region shown, for the navigation bar: the window's two edges
             in this band's bases, out of the gaps the band lets in, as
             getRegionOffsetByX gives them on any other move. It was the
             landed base, in the band left behind's bases - so off by every
             gap before it there - and that plus the window's width in
             pixels: a 68 bp window panned to read as 1,244 bp. */
          const navContext = curViewRegion?.getNavigationContext();
          if (navContext) {
            const lastBase = navContext.getTotalBases() - 1;
            const genomeBaseAt = (x: number) =>
              navContext.toGaplessCoordinate(
                Math.max(
                  0,
                  Math.min(Math.round(drawModel.xToBase(x)), lastBase),
                ),
              );
            onNewRegion(genomeBaseAt(start), genomeBaseAt(end));
          }

          // dragX still describes the region we came from not the new region gaps and region data. The two strips
          // inflate by different gap counts, so carrying the same scroll offset
          // across the handoff lands on a different genomic position - that is
          // the jump. Re-anchor it to the coordinate we actually landed on.
          //
          // the renderer's relationship is
          //     viewWindow.start = stripInset + (cleanStart - cleanInset)
          //     dragX            = dataIdx * w - s
          // with s the offset inside this region's middle window, so pinning s
          // to the landed position keeps the view continuous and leaves
          // cleanStart consistent with the window above on the next sync.
          const subWindowOffset = start - startViewWindow.start;
          const targetDragX =
            newDrawData.curDataIdx * windowWidthRef.current - subWindowOffset;

          // re adjust the mouse dragX position because of different region size because of gaps

          if (scrollPanEnabled && hasPangenome.current) {
            /* Not now, while the old band's picture is still up - it would
               slide by the correction before the new one replaces it - but
               when the new one is committed (onBandDrawn), or, mid-drag,
               when the pointer lets go. */
            pendingReanchor.current = {
              dataIdx: newDrawData.curDataIdx,
              targetDragX,
              dragAt: getDragX(),
            };
          } else if (scrollPanEnabled && !isDragging.current) {
            clampScrollTo(targetDragX);
          }
        } else {
          const tmpCur = globalTrackState.current.viewWindow;
          let tmpStart;
          let tmpEnd;
          if (tmpCur) {
            tmpStart = tmpCur.start;
            tmpEnd = tmpCur.end;
          } else {
            tmpStart = 0;
            tmpEnd = 1;
          }
          let curBpInterval;
          const viewWindowRegion = objToInstanceAlign(
            primaryVisData.viewWindowRegion,
          );

          curBpInterval = getRegionOffsetByX(
            viewWindowRegion,
            panRemainder(getDragX(), windowWidthRef.current) -
              (side.current === "left" ? windowWidthRef.current : 0),
          );
          onNewRegion(curBpInterval.start, curBpInterval.end);
          const start =
            tmpStart - windowWidthRef.current + startViewWindow.start;
          const end = start + windowWidthRef.current;
          curViewWindow = new OpenInterval(start, end);
        }
      } else {
        curViewWindow = globalTrackState.current.viewWindow;
      }

      // Make the region's stored viewWindow authoritative. createRegionTrackState
      // stamped it with whatever was current when the window was created, and
      // several draw paths read it straight off globalTrackState rather than
      // from newDrawData - TrackFactory spreads the stored trackState first and
      // only overwrites viewWindow when newDrawData carries one. That stale
      // value is what a track can paint with on its first frame before the
      // fresh one arrives.
      if (
        curViewWindow &&
        globalTrackState.current?.trackStates?.[newDrawData.curDataIdx]
          ?.trackState
      ) {
        globalTrackState.current.trackStates[
          newDrawData.curDataIdx
        ].trackState.viewWindow = curViewWindow;
      }

      for (const trackId in newDrawData.trackToDrawId) {
        let configOptions;
        let curTrackModel;
        if (
          trackManagerState.current.globalConfig &&
          trackId in trackManagerState.current.globalConfig
        ) {
          configOptions =
            trackManagerState.current.globalConfig[trackId].configOptions;
        } else {
          curTrackModel = getTrackModelById(trackId);

          if (
            curTrackModel &&
            trackOptionMap[
              `${trackManagerState.current.caches[trackId].trackType}`
            ]
          ) {
            configOptions = {
              ...trackOptionMap[
                `${trackManagerState.current.caches[trackId].trackType}`
              ].defaultOptions,
              ...curTrackModel.options,
            };
          }
        }

        if (
          configOptions &&
          configOptions.group &&
          trackManagerState.current.caches[trackId].trackType in
            numericalTracksGroup
        ) {
          const groupId = configOptions.group;

          if (!completedFetchedRegion.current.groups[`${groupId}`]) {
            completedFetchedRegion.current.groups[`${groupId}`] = {};
          }
          completedFetchedRegion.current.groups[`${groupId}`][`${trackId}`] =
            newDrawData.trackToDrawId[`${trackId}`];
        } else {
          aggViewWindowData(
            curViewWindow,
            newDrawData.curDataIdx,
            {
              [trackId]: false,
            },
            true,
          );
          completedFetchedRegion.current.done[`${trackId}`] =
            newDrawData.trackToDrawId[`${trackId}`];
          setDraw({
            trackToDrawId: { ...completedFetchedRegion.current.done },
            viewWindow:
              bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
                ? { start: 0, end: windowWidthRef.current }
                : curViewWindow,
            completedFetchedRegion,
            curDataIdx: newDrawData.curDataIdx,
          });
        }
      }

      for (const groupId in completedFetchedRegion.current.groups) {
        const fetchFinishGroupKeys = Object.keys(
          completedFetchedRegion.current.groups[`${groupId}`],
        );

        const groupKeyInState = trackManagerState.current.tracks
          .filter(
            (track) =>
              track.options &&
              String(track.options.group) === groupId &&
              track.type in numericalTracksGroup,
          )
          .map((track) => track.id);

        const haveAllGroupElements =
          groupKeyInState.length > 0 &&
          groupKeyInState.every((trackId) =>
            fetchFinishGroupKeys.includes(trackId),
          );

        if (haveAllGroupElements) {
          aggViewWindowData(
            curViewWindow,
            newDrawData.curDataIdx,
            {
              ...completedFetchedRegion.current.groups[`${groupId}`],
            },
            true,
          );
          completedFetchedRegion.current.done = {
            ...completedFetchedRegion.current.done,
            ...completedFetchedRegion.current.groups[`${groupId}`],
          };

          setDraw({
            trackToDrawId: { ...completedFetchedRegion.current.done },
            viewWindow:
              bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
                ? { start: 0, end: windowWidthRef.current }
                : curViewWindow,
            completedFetchedRegion,
            curDataIdx: newDrawData.curDataIdx,
          });
        }
      }

      // ,
      // );
    }
  }
  // MARK: createCache
  async function createCache(fetchRes: { [key: string]: any }) {
    if (fetchRes["fileInfos"]) {
      trackManagerState.current.caches[`${fetchRes.id}`]["fileInfos"] =
        fetchRes.fileInfos;
    }

    if (
      isInteger(fetchRes.missingIdx) &&
      trackManagerState.current.caches[`${fetchRes.id}`][fetchRes.missingIdx]
    ) {
      const currDataIdx = Number.isInteger(fetchRes.trackDataIdx)
        ? fetchRes.trackDataIdx
        : dataIdx.current;
      const initialIdx = [currDataIdx + 1, currDataIdx, currDataIdx - 1];

      if (fetchRes?.errorType) {
        trackManagerState.current.caches[`${fetchRes.id}`]["error"] =
          fetchRes?.errorType;
      } else {
        if (fetchRes.trackModel.shouldPlaceRegion) {
          for (let i = 0; i < 3; i++) {
            trackManagerState.current.caches[`${fetchRes.id}`][initialIdx[i]][
              "dataCache"
            ] = fetchRes.result;
          }
        } else {
          trackManagerState.current.caches[`${fetchRes.id}`][
            fetchRes.missingIdx
          ]["dataCache"] = fetchRes.result;
        }
      }
    }
  }

  // MARK: TOOL
  // handle SELECTABLE DRAG AREA TO GET DATA FOR TOOL FUNCTIONS and other tools functions
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________

  function onRegionSelected(
    startbase: number,
    endbase: number,
    toolTitle: number | string = "isJump",
    highlightSearch: boolean = false,
  ) {
    const newLength = endbase - startbase;

    if (newLength < MIN_VIEW_REGION_SIZE) {
      const amountToExpand = 0.5 * (MIN_VIEW_REGION_SIZE - newLength);
      startbase -= amountToExpand;
      endbase += amountToExpand;
    }

    // drag select zoom in or zoom factor options or regionController/highlight jump
    if (
      String(toolTitle) in zoomFactors ||
      toolTitle === Tool.Zoom ||
      toolTitle === Tool.PanLeft ||
      toolTitle === Tool.PanRight ||
      toolTitle === "isJump"
    ) {
      trackManagerState.current.viewRegion._startBase = startbase;
      trackManagerState.current.viewRegion._endBase = endbase;
      // onNewRegionSelect(startbase, endbase, highlightSearch);
      throttleOnNewRegionSelect.current(startbase, endbase, highlightSearch);
    }
    // adding new highlight region
    else if (toolTitle === Tool.Highlight) {
      let newHightlight = {
        start: startbase,
        end: endbase,
        display: true,
        color: "rgba(0, 123, 255, 0.25)",
        tag: "",
      };
      const tmpHighlight = [...highlights, newHightlight];
      onNewHighlight(tmpHighlight);
    }
  }
  function convertOldCoordinates(
    base: number,
    _gaps,
    _cumulativeGapBases,
  ): number {
    const index = _.sortedIndexBy(_gaps, { contextBase: base }, "contextBase");
    const gapBases = _cumulativeGapBases[index] || 0; // Out-of-bounds index can happen if there are no gaps.

    return base + gapBases;
  }
  function createHighlight(highlightArr: Array<any>) {
    let resHighlights: Array<any> = [];

    const navBuilds =
      globalTrackState.current.trackStates?.[
        draw?.completedFetchedRegion?.current?.key
      ]?.trackState?.genomicFetchCoord?.[genomeConfig.genome.getName()]
        ?.navContextBuilder;

    const drawModel = new LinearDrawingModel(
      curViewWindowRegion,
      windowWidthRef.current,
    );

    for (const curhighlight of highlightArr) {
      let newIntervalEnd;
      let newIntervalStart;

      if (navBuilds) {
        newIntervalStart = convertOldCoordinates(
          curhighlight.start,
          navBuilds._gaps,
          navBuilds._cumulativeGapBases,
        );
        newIntervalEnd = convertOldCoordinates(
          curhighlight.end,
          navBuilds._gaps,
          navBuilds._cumulativeGapBases,
        );
      } else {
        newIntervalStart = curhighlight.start;
        newIntervalEnd = curhighlight.end;
      }

      const xRegion = drawModel.baseSpanToXSpan(
        new OpenInterval(newIntervalStart, newIntervalEnd),
      );

      const start =
        xRegion.start +
        Math.floor(-getDragX() / windowWidthRef.current) *
          windowWidthRef.current;

      const end =
        xRegion.end +
        Math.floor(-getDragX() / windowWidthRef.current) *
          windowWidthRef.current;
      let tmpObj = {
        xPos: start,
        width: end - start,
        side: "right",
        start: curhighlight.start,
        end: curhighlight.end,
        color: curhighlight.color,
        display: curhighlight.display,
        tag: curhighlight.tag,
      };

      resHighlights.push(tmpObj);
    }

    return resHighlights;
  }

  function toolSelect(toolTitle: string) {
    const newSelectedTool: { [key: string]: any } = {};
    newSelectedTool["isSelected"] = false;

    if (toolTitle === Tool.PanLeft || toolTitle === Tool.PanRight) {
      /* Through the region model, as a zoom is: it keeps the window inside
         the genome, so a step past either end stops at it. Past chr1's end
         in the HPRC pangenome there was nothing to show, and the region
         string came back from no segments at all - the view crashed. */
      const region = new DisplayedRegionModel(
        curGenomeConfig.current?.navContext,
        bpX.current,
        bpX.current + bpRegionSize.current,
      );
      if (toolTitle === Tool.PanLeft) region.panLeft();
      else region.panRight();
      onRegionSelected(
        region._startBase as number,
        region._endBase as number,
        toolTitle,
      );
    } else if (String(toolTitle) in zoomFactors) {
      let useDisplayFunction = new DisplayedRegionModel(
        curGenomeConfig.current?.navContext,
        bpX.current,
        bpX.current + bpRegionSize.current,
      );
      let res = useDisplayFunction.zoom(zoomFactors[`${toolTitle}`].factor);
      onRegionSelected(
        res._startBase as number,
        res._endBase as number,
        toolTitle,
      );
    } else if (tool.tool === Tool.Drag) {
      newSelectedTool.isSelected = false;
    } else {
      if (
        tool.tool &&
        tool.tool !== Tool.highlightMenu &&
        tool.tool !== Tool.ReorderMany &&
        tool.tool !== Tool.History
      ) {
        newSelectedTool.isSelected = true;
      }
    }

    // if (!tool.tool) {
    //   newSelectedTool["title"] = Tool.Drag;
    // } else {
    newSelectedTool["title"] = toolTitle;
    // }

    isToolSelected.current = newSelectedTool.isSelected;
    updateScrollFreeze();

    return newSelectedTool;
  }
  // MARK: InitState
  // state management functions
  //______________________________________________________________________________________________________________
  //______________________________________________________________________________________________________________
  //______________________________________________________________________________________________________________

  function initTrackFetchCache(initTrackModel: { [key: string]: any }) {
    if (!trackManagerState.current.caches[`${initTrackModel.id}`]) {
      trackManagerState.current.caches[`${initTrackModel.id}`] = {};
    }

    if (initTrackModel.type === "genomealign") {
      if (basePerPixel.current < 10) {
        useFineModeNav.current = true;
      }

      hasGenomeAlign.current = true;
    }
    if (initTrackModel.type === PANGENOME_TRACK_TYPE) {
      useFineModeNav.current = true;
      hasGenomeAlign.current = true;
      hasPangenome.current = true;
    }

    if (
      initTrackModel.type in
      {
        matplot: "",
        dynamic: "",
        dynamicbed: "",
        dynamiclongrange: "",
        dynamichic: "",
      }
    ) {
      initTrackModel.tracks?.map((trackModel: TrackModel, index: any) => {
        trackModel.id = `${initTrackModel.id}` + "subtrack" + `${index}`;
      });
    }
    trackManagerState.current.caches[`${initTrackModel.id}`]["queryGenome"] =
      "querygenome" in initTrackModel && initTrackModel.querygenome
        ? initTrackModel.querygenome
        : "genome" in initTrackModel.metadata && initTrackModel.metadata.genome
          ? initTrackModel.metadata.genome
          : curGenomeConfig.current.genome.getName();

    const queryGenome =
      trackManagerState.current.caches[`${initTrackModel.id}`]["queryGenome"];
    trackManagerState.current.caches[`${initTrackModel.id}`]["usePrimaryNav"] =
      queryGenome && queryGenome !== curGenomeConfig.current.genome.getName()
        ? false
        : true;

    trackManagerState.current.caches[`${initTrackModel.id}`][
      "useExpandedLoci"
    ] = initTrackModel.type in trackUsingExpandedLoci;
    trackManagerState.current.caches[`${initTrackModel.id}`]["firstLoad"] =
      true;
    trackManagerState.current.caches[`${initTrackModel.id}`]["trackType"] =
      initTrackModel.type;

    const existing = getTrackModelById(initTrackModel.id);
    if (existing) {
      trackManagerState.current.tracks = trackManagerState.current.tracks.map(
        (t: any) =>
          String(t.id) === String(initTrackModel.id) ? initTrackModel : t,
      );
    } else {
      trackManagerState.current.tracks.push(initTrackModel);
    }
    trackManagerState.current.caches[`${initTrackModel.id}`]["error"] = null;

    const tm = initTrackModel;
    if (!trackManagerState.current.globalConfig) {
      trackManagerState.current.globalConfig = {};
    }
    let trackManagerRef = {};
    if (interactionTracks.has(tm.type)) {
      trackManagerRef = { trackManagerRef: block.current };
    }
    trackManagerState.current.globalConfig[`${tm.id}`] = {
      configOptions: {
        ...(trackOptionMap[tm.type]
          ? trackOptionMap[`${tm.type}`].defaultOptions
          : {}),
        ...(tm.options || {}),
        ...trackManagerRef,
        usePrimaryNav:
          trackManagerState.current.caches[`${initTrackModel.id}`][
            "usePrimaryNav"
          ],
      },
      trackModel: tm,
      id: tm.id,
    };
  }

  function getTrackModelById(id: any) {
    return (
      trackManagerState.current.tracks.find(
        (t: any) => String(t.id) === String(id),
      ) || null
    );
  }
  const refreshState = () => {
    initialLoad.current = true;
    if (heldBandDraw.current) clearTimeout(heldBandDraw.current.timer);
    heldBandDraw.current = null;
    shownBandIdx.current = null;
    pendingReanchor.current = null;
    completedFetchedRegion.current = {
      key: -0,
      done: {},
      groups: {},
    };
    useFineModeNav.current = false;
    trackManagerId.current = "";
    leftStartCoord.current = 0;
    rightStartCoord.current = 0;
    bpRegionSize.current = 0;
    pixelPerBase.current = 0;

    messageQueue.current = [];
    bpX.current = 0;
    maxBp.current = 0;
    minBp.current = 0;
    selectedTracks.current = {};
    mousePositionRef.current = { x: 0, y: 0 };
    trackManagerState.current = {
      bundleId: "",
      customTracksPool: [],
      darkTheme: false,
      genomeName: curGenomeConfig.current
        ? curGenomeConfig.current.genome.getName()
        : "",
      highlights: [],
      isShowingNavigator: true,
      layout: {
        global: {},
        layout: {},
        borders: [],
      },
      metadataTerms: [],
      regionSetView: null,
      regionSets: [],
      viewRegion: new DisplayedRegionModel(
        curGenomeConfig.current.navContext,
        curGenomeConfig.current.defaultRegion.start,
        curGenomeConfig.current.defaultRegion.end,
      ),
      trackLegendWidth: legendWidth,
      tracks:
        tracks && tracks.length >= 0
          ? tracks.filter((trackModel) => trackModel.type !== "g3d")
          : curGenomeConfig.current.defaultTracks,
    };

    configMenuPos.current = {};
    lastDragX.current = 0;
    basePerPixel.current = 0;
    frameID.current = 0;
    lastX.current = 0;
    dragX.current = 0;
    dragXBase.current = 0;
    lastScrollLeft.current = scrollRunwayWindows * windowWidthRef.current;
    needScrollReset.current = true;
    scrollFastRef.current = false;
    pendingDrawRef.current = null;
    if (scrollIdleTimer.current !== null) {
      clearTimeout(scrollIdleTimer.current);
      scrollIdleTimer.current = null;
    }
    if (scrollPanEnabled && scrollRootRef.current) {
      ignoreScrollRef.current = true;
      const resetAnchor = scrollRunwayWindows * windowWidthRef.current;
      scrollRootRef.current.scrollLeft = resetAnchor;
      dragXBase.current += scrollRootRef.current.scrollLeft - resetAnchor;
      lastScrollLeft.current = scrollRootRef.current.scrollLeft;
      requestAnimationFrame(() => {
        ignoreScrollRef.current = false;
      });
    }
    side.current = "right";
    isDragging.current = false;
    rightSectionSize.current = [windowWidthRef.current];
    leftSectionSize.current = [];

    // let highlightElement = createHighlight(highlights);
    globalTrackState.current = {
      rightIdx: 0,
      leftIdx: 1,
      viewWindow: new OpenInterval(
        windowWidthRef.current,
        windowWidthRef.current * 2,
      ),
      trackStates: {},
    };
    trackManagerState.current.caches = {};
    // setHighLightElements([...highlightElement]);
    dataIdx.current = -0;

    setConfigMenu(null);
  };

  function initializeTracks() {
    // set initial track manager control values and create fetch instance for track that can't use worker like hic.

    leftStartCoord.current = curGenomeConfig.current.defaultRegion.start;
    rightStartCoord.current = curGenomeConfig.current.defaultRegion.end;

    bpRegionSize.current = rightStartCoord.current - leftStartCoord.current;
    basePerPixel.current = bpRegionSize.current / windowWidthRef.current;
    pixelPerBase.current = windowWidthRef.current / bpRegionSize.current;

    bpX.current = leftStartCoord.current;
    maxBp.current = rightStartCoord.current;
    minBp.current = leftStartCoord.current;

    const newTrackComponents: Array<any> = [];

    // loop through trackmanager checking to see if the track is already created else if create a new one with default valuies

    for (let i = 0; i < trackManagerState.current.tracks.length; i++) {
      // else if (trackManagerState.current.tracks[i].type === "bam") {
      //   fetchInstances.current[`${trackManagerState.current.tracks[i].id}`] =
      //     new BamSource(trackManagerState.current.tracks[i].url);
      // }

      const newLegendRef = createRef();

      trackManagerState.current.tracks[i]["legendWidth"] = legendWidth;
      initTrackFetchCache(trackManagerState.current.tracks[i]);
      newTrackComponents.push({
        trackIdx: i,
        id: trackManagerState.current.tracks[i].id,
        component: TrackFactory,
        legendRef: newLegendRef,
        trackModel: trackManagerState.current.tracks[i],
        hasAllRegionData: false,
      });
    }

    // initialize globalTrackConfig for each track
    addTermToMetaSets(trackManagerState.current.tracks);

    createRegionTrackState(
      1,
      "right",
      new OpenInterval(windowWidthRef.current, windowWidthRef.current * 2),
    );

    queueRegionToFetch(0);

    setTrackComponents(newTrackComponents);
  }
  // MARK: sigTrackLoad
  function signalTrackLoadComplete(trackId: any) {
    if (preload.current) {
      preloadedTracks.current[`${trackId}`] = "";
      if (
        Object.keys(preloadedTracks.current).length === trackComponents.length
      ) {
        preloadedTracks.current = {};
        preload.current = false;
        initialLoad.current = false;
        setSelectedTool((prevState) => {
          if (
            tool.tool &&
            (tool.tool === Tool.Reorder ||
              tool.tool === Tool.Highlight ||
              tool.tool === Tool.Zoom)
          ) {
            const newSelectedTool = toolSelect(tool.tool);
            return newSelectedTool;
          } else {
            return {
              isSelected: false,
              title: Tool.Drag,
            };
          }
        });

        const isSelected: Array<any> = [];
        tracks.map((item) => {
          if (item.isSelected) {
            isSelected.push(item.id);
          }
        });

        for (const key in selectedTracks.current) {
          if (!(key in isSelected)) {
            if (trackComponents) {
              if (trackComponents) {
                for (const component of trackComponents) {
                  if (component.id === key) {
                    delete selectedTracks.current[key];
                  }
                }
              }
            }
          }
        }
        for (const key of isSelected) {
          if (key! in selectedTracks.current) {
            continue;
          } else {
            for (const component of trackComponents) {
              if (component.id === key) {
                // component.legendRef.current.style.backgroundColor =
                //   "lightblue";
                selectedTracks.current[key!] = "";
              }
            }
          }
        }
      }
    }
  }
  function getHighlightedXs() {
    let resHighlights: Array<any> = [];

    const navBuilds =
      globalTrackState.current.trackStates?.[
        draw?.completedFetchedRegion?.current?.key
      ]?.trackState?.genomicFetchCoord?.[genomeConfig.genome.getName()]
        ?.navContextBuilder;

    const drawModel = new LinearDrawingModel(
      curViewWindowRegion,
      windowWidthRef.current,
    );

    for (const curhighlight of highlights) {
      let newIntervalEnd;
      let newIntervalStart;

      if (navBuilds) {
        newIntervalStart = convertOldCoordinates(
          curhighlight.start,
          navBuilds._gaps,
          navBuilds._cumulativeGapBases,
        );
        newIntervalEnd = convertOldCoordinates(
          curhighlight.end,
          navBuilds._gaps,
          navBuilds._cumulativeGapBases,
        );
      } else {
        newIntervalStart = curhighlight.start;
        newIntervalEnd = curhighlight.end;
      }

      const xRegion = drawModel.baseSpanToXSpan(
        new OpenInterval(newIntervalStart, newIntervalEnd),
      );
      const start = xRegion.start;

      const end = xRegion.end;
      let tmpObj = {
        xPos: start,
        width: end - start,
        side: "right",
        start: curhighlight.start,
        end: curhighlight.end,
        color: curhighlight.color,
        display: curhighlight.display,
        tag: curhighlight.tag,
      };

      resHighlights.push(tmpObj);
    }
    return resHighlights;
  }
  function sentScreenshotData(trackDataObj: { trackId: any }) {
    screenshotDataObj.current[`${trackDataObj.trackId}`] = trackDataObj;
    if (
      Object.keys(screenshotDataObj.current).length === trackComponents.length
    ) {
      const curTracks = trackManagerState.current.tracks.filter(
        (trackModel) => trackModel.type !== "g3d",
      );

      const convertedITrackModel = curTracks
        .filter((item) => {
          if (
            item.type === "dynamicbed" ||
            item.type === "dynamic" ||
            item.type === "dynamichic" ||
            item.type === "dynamiclongrange"
          ) {
            return false;
          }

          const screenshotData =
            screenshotDataObj &&
            screenshotDataObj.current &&
            screenshotDataObj.current[`${item.id}`];

          if (screenshotData && screenshotData.isError) {
            // remove errored entry from screenshot data and exclude from converted tracks
            try {
              delete screenshotDataObj.current[`${item.id}`];
            } catch (e) {}
            return false;
          }

          return true;
        })
        .map((item) => convertTrackModelToITrackModel(item));

      const totalBases = curGenomeConfig.current?.navContext?._totalBases;
      const noViewWindowOffset =
        totalBases !== undefined && bpRegionSize.current >= totalBases;

      const currViewWindow = noViewWindowOffset
        ? new OpenInterval(0, windowWidthRef.current)
        : globalTrackState.current.viewWindow;
      let trackState = _.cloneDeep(
        globalTrackState.current?.trackStates?.[dataIdx.current]?.trackState,
      );

      const xDiff = noViewWindowOffset
        ? 0
        : currViewWindow.start - windowWidthRef.current;

      const sameRegionViewWindow = noViewWindowOffset
        ? { start: 0, end: windowWidthRef.current }
        : {
            start:
              trackState?.genomicFetchCoord[trackState.primaryGenName]
                ?.primaryVisData?.viewWindow?.start + xDiff,
            end:
              trackState?.genomicFetchCoord[trackState.primaryGenName]
                ?.primaryVisData?.viewWindow?.end + xDiff,
          };
      const newScreenShot = getHighlightedXs();
      setScreenshotData({
        tracks: convertedITrackModel,
        trackData: screenshotDataObj.current,
        highlights: newScreenShot,
        viewWindow: sameRegionViewWindow,
        windowWidth: windowWidthRef.current,
        legendWidth,
        xOffset: xDiff,
        selectedRegionSet: selectedRegionSet,
      });
      screenshotDataObj.current = {};
    }
  }

  // MARK: METATERMS
  function addTermToMetaSets(tracks: Array<any>) {
    setMetaSets((prev) => {
      const allKeys = tracks.map((track) => Object.keys(track.metadata));
      const metaKeys = _.union(...allKeys);
      const toBeAdded = metaKeys.filter((key) => !prev.terms.includes(key));
      if (toBeAdded.length === 0) return prev;
      const newSuggestedMetaSets = new Set([
        ...prev.suggestedMetaSets,
        ...toBeAdded,
      ]);
      return { ...prev, suggestedMetaSets: newSuggestedMetaSets };
    });
  }
  function onNewTerms(newTermsList: Array<any>) {
    setMetaSets((prev) => {
      const newSuggestedMetaSets = new Set(
        [...prev.suggestedMetaSets].filter(
          (term) => !newTermsList.includes(term),
        ),
      );
      const newTerms = Array.from(new Set([...prev.terms, ...newTermsList]));
      return {
        ...prev,
        terms: newTerms,
        suggestedMetaSets: newSuggestedMetaSets,
      };
    });
  }

  function onRemoveTerm(termsToRemove: string[]) {
    setMetaSets((prev) => {
      const newTerms = prev.terms.filter((t) => !termsToRemove.includes(t));
      const newSuggestedMetaSets = new Set(prev.suggestedMetaSets);
      termsToRemove.forEach((term) => newSuggestedMetaSets.add(term));
      return {
        ...prev,
        terms: newTerms,
        suggestedMetaSets: newSuggestedMetaSets,
      };
    });
  }
  async function onColorBoxClick(metaDataKey, value) {
    await onConfigMenuClose();
    const stringValue = value;

    const isSameSelection =
      activeColorSelection.current !== null &&
      activeColorSelection.current.metaDataKey === metaDataKey &&
      activeColorSelection.current.value === stringValue;

    const newSelectedTracks: { [key: string]: any } = {};

    const newTrackModelArr: Array<any> = trackManagerState.current.tracks.map(
      (track) => {
        if (isSameSelection || !track.metadata) {
          return new TrackModel({ ...track, isSelected: false });
        }
        const metaStringValue = Array.isArray(track.metadata[`${metaDataKey}`])
          ? track.metadata[`${metaDataKey}`][
              track.metadata[`${metaDataKey}`].length - 1
            ]
          : track.metadata[`${metaDataKey}`];
        if (
          track.metadata[`${metaDataKey}`] &&
          metaStringValue === stringValue
        ) {
          newSelectedTracks[`${track.id}`] = "";
          return new TrackModel({ ...track, isSelected: true });
        }
        return new TrackModel({ ...track, isSelected: false });
      },
    );

    trackManagerState.current.tracks = newTrackModelArr;
    selectedTracks.current = newSelectedTracks;
    activeColorSelection.current = isSameSelection
      ? null
      : { metaDataKey, value: stringValue };
    onTracksChange(newTrackModelArr);
  }

  // MARK: USEEFFECTS
  // USEEFFECTS
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________
  //_________________________________________________________________________________________________________________________________

  useEffect(() => {
    if (metaSets.terms.length === 0) return;
    const currentTracks = trackManagerState.current.tracks;
    if (!currentTracks || currentTracks.length === 0) return;
    const newTermValues: { [term: string]: string[] } = {};
    for (const term of metaSets.terms) {
      const values = new Set<string>();
      currentTracks.forEach((track: any) => {
        const v = track.metadata?.[term];
        if (v !== undefined && v !== null && v !== "") {
          if (Array.isArray(v)) v.forEach((vi: any) => values.add(String(vi)));
          else values.add(String(v));
        }
      });
      newTermValues[term] = Array.from(values);
    }
    setMetaSets((prev) => ({ ...prev, termValues: newTermValues }));
  }, [metaSets.terms]);

  useEffect(() => {
    // terminate the worker and listener when TrackManager  is unmounted

    const parentElement = block.current;
    const clearCachedRect = (event?: Event) => {
      if (
        scrollPanEnabled &&
        event &&
        event.target instanceof Element &&
        event.target.hasAttribute("data-eg-scroll-root")
      ) {
        return;
      }
      parentRectCache.current = null;
    };
    if (parentElement) {
      parentElement.addEventListener("mouseenter", handleMouseEnter);
      parentElement.addEventListener("mouseleave", handleMouseLeave);
      window.addEventListener("scroll", clearCachedRect, true);
    }
    if (scrollPanEnabled && !document.getElementById("eg-scroll-style")) {
      const styleEl = document.createElement("style");
      styleEl.id = "eg-scroll-style";
      styleEl.textContent =
        "[data-eg-scroll-root]::-webkit-scrollbar{display:none;width:0;height:0}";
      document.head.appendChild(styleEl);
    }

    if (genomeConfig) {
      curGenomeConfig.current = _.cloneDeep(genomeConfig);
      prevWindowWidth.current = windowWidthRef.current;
      curGenomeConfig.current["defaultRegion"] = new OpenInterval(
        userViewRegion._startBase!,
        userViewRegion._endBase!,
      );
      curGenomeConfig.current["navContext"] = userViewRegion._navContext;

      trackManagerState.current.genomeName = genomeConfig.genome.getName();
      trackManagerState.current.tracks =
        tracks && tracks.length >= 0
          ? tracks.filter((trackModel) => trackModel.type !== "g3d")
          : genomeConfig.defaultTracks.filter(
              (trackModel) => trackModel.type !== "g3d",
            );

      initializeTracks();
      preload.current = true;

      if (scrollPanEnabled) {
        (window as any).__egScroll = {
          mode: "A",
          get commits() {
            return scrollDebug.current.commits;
          },
          get reanchors() {
            return scrollDebug.current.reanchors;
          },
          forceRecenter: () => recenterBand(),
          getState: () => {
            const visStart =
              leftStartCoord.current + -getDragX() * basePerPixel.current;
            return {
              scrollLeft: scrollRootRef.current?.scrollLeft ?? 0,
              basePerPixel: basePerPixel.current,
              visibleStartBp: visStart,
              visibleEndBp: visStart + bpRegionSize.current,
              bandWidthPx: scrollRootRef.current
                ? scrollRootRef.current.scrollWidth
                : 0,
            };
          },
        };
      }

      escapeRef.current = () => {
        if (Object.keys(selectedTracks.current).length > 0) {
          onTrackUnSelect();
          onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
          onConfigMenuClose();
        }
      };
    }
    return () => {
      if (scrollIdleTimer.current !== null) {
        clearTimeout(scrollIdleTimer.current);
        scrollIdleTimer.current = null;
      }
      if (scrollPanEnabled) {
        if ((window as any).__egScroll) {
          delete (window as any).__egScroll;
        }
      }
      refreshState();
      if (infiniteScrollWorkers.current) {
        infiniteScrollWorkers.current.worker.forEach((workerObj) => {
          workerObj.hasOnMessage = false;
        });
      }
      if (fetchGenomeAlignWorker.current) {
        fetchGenomeAlignWorker.current.hasOnMessage = false;
      }
      if (parentElement) {
        parentElement.removeEventListener("mouseenter", handleMouseEnter);
        parentElement.removeEventListener("mouseleave", handleMouseLeave);
        window.removeEventListener("scroll", clearCachedRect, true);
      }
    };
  }, []);

  useEffect(() => {
    // add Listenser again because javacript dom only have the old trackComponents value
    // it gets the trackComponents at creation so when trackComponent updates we need to
    // add the listener so it can get the most updated trackCom
    // this also include other state changes values such windowWidth

    cancelAnimationFrame(frameID.current);
    frameID.current = requestAnimationFrame(() => {
      if (scrollPanEnabled) {
        updateScrollFreeze();
        if (needScrollReset.current) {
          needScrollReset.current = false;
          resetScrollToCenter();
        } else {
          applyScrollTransforms();
        }
        return;
      }
      if (trackWrapperRef.current) {
        trackWrapperRef.current.style.transform = `translate3d(${dragX.current}px, 0, 0)`;
        trackWrapperRef.current
          .querySelectorAll(".Track-border-container")
          .forEach((border) => {
            (border as HTMLElement).style.transform =
              `translate3d(${-dragX.current}px, 0, 0)`;
          });
      }

      trackComponents.forEach((component) => {
        if (component.legendRef.current) {
          (component.legendRef.current as HTMLElement).style.transform =
            `translate3d(${-dragX.current}px, 0, 0)`;
        }
      });
    });

    // Pointer events cover mouse, pen and touch, and the drag can only start
    // from onPointerDown, so the mouse compatibility events would only ever
    // re-run these handlers with a different pageX resolution.
    document.addEventListener("pointermove", handleMove);
    document.addEventListener("pointerup", handleMouseUp);
    return () => {
      document.removeEventListener("pointermove", handleMove);
      document.removeEventListener("pointerup", handleMouseUp);
    };
  }, [trackComponents, windowWidthRef.current]);

  useEffect(() => {
    if (!initialLoad.current) {
      const toggleTool = tool.tool;

      if (tool.tool === "Drag") {
        dragOn.current = true;
      } else if (lastSelectedTool.current === "Drag" && toggleTool === null) {
        dragOn.current = false;
      }
      if (toggleTool !== null) {
        lastSelectedTool.current = toggleTool;
        setSelectedTool(toolSelect(toggleTool));
      } else {
        dragOn.current = false;
        setSelectedTool({
          isSelected: false,
          title: null,
        });
      }
      updateScrollFreeze();
    }
  }, [tool.tool]);

  useEffect(() => {
    if (!initialLoad.current && tool.actionTool) {
      toolSelect(tool.actionTool);
    }
  }, [tool.actionCount]);

  // MARK: trackSizeCha
  function deleteCache() {
    for (const key in trackManagerState.current.caches) {
      const trackCache = trackManagerState.current.caches[key];

      // if (trackCache.trackType === "genomealign") {
      for (const dataKey in trackCache) {
        if (isInteger(dataKey)) {
          if (trackManagerState.current.caches[key][dataKey].xvalues) {
            delete trackManagerState.current.caches[key][dataKey].xvalues;
          }
          if (trackManagerState.current.caches[key][dataKey].placeFeature) {
            delete trackManagerState.current.caches[key][dataKey].placeFeature;
          }

          delete trackManagerState.current.caches[key][dataKey].dataCache;
        }
        // }
        // } else {
        //   for (const cacheDataIdx in trackCache) {
        //     if (isInteger(cacheDataIdx)) {
        //       if (
        //         "xvalues" in trackManagerState.current.caches[key][cacheDataIdx]
        //       ) {
        //         delete trackManagerState.current.caches[key][cacheDataIdx]
        //           .xvalues;
        //       }
        //     }
        //   }
      }
    }

    if (basePerPixel.current < 10 || hasPangenome.current) {
      useFineModeNav.current = true;
    } else {
      useFineModeNav.current = false;
    }
  }
  function trackSizeChange() {
    if (!curGenomeConfig.current) return;

    const currDataIdx = dataIdx.current;
    const regionIdx = [currDataIdx + 1, currDataIdx, currDataIdx - 1];
    for (let idx of regionIdx) {
      if (!globalTrackState.current?.trackStates?.[idx]) {
        return;
      }
    }
    if (selectedRegionSet) {
      const updatedGenomeConfig = _.cloneDeep(curGenomeConfig.current);
      if (userViewRegion) {
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          userViewRegion._startBase!,
          userViewRegion._endBase!,
        );
        updatedGenomeConfig.navContext = userViewRegion._navContext;
      } else {
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          viewRegion._startBase,
          viewRegion._endBase,
        );
        updatedGenomeConfig.navContext = viewRegion._navContext;
      }
      curGenomeConfig.current = updatedGenomeConfig;

      preload.current = true;

      refreshState();
      initializeTracks();
    } else {
      const trackToDrawId: { [key: string]: any } = {};
      completedFetchedRegion.current.key = dataIdx.current;
      completedFetchedRegion.current.done = {};
      completedFetchedRegion.current.groups = {};

      const prevStateWindowWidth = prevWindowWidth.current;

      const newWindowWidth = windowWidthRef.current;
      prevWindowWidth.current = windowWidthRef.current;

      for (let id in globalTrackState.current.trackStates) {
        const curTrackState = _.cloneDeep(
          globalTrackState.current.trackStates[id].trackState,
        );
        if (!curTrackState.visData) {
          continue;
        }

        const prevXDist =
          globalTrackState.current.trackStates[id].trackState.xDist;

        const newXDist = (prevXDist / prevStateWindowWidth) * newWindowWidth;

        const curFetchRegionNav =
          globalTrackState.current.trackStates[id].trackState.visData
            .viewWindowRegion;

        const curVisRegion =
          globalTrackState.current.trackStates[id].trackState.visData.visRegion;

        const pixelsPerBase =
          windowWidthRef.current / curFetchRegionNav.getWidth();
        const expandedWidth = curVisRegion.getWidth() * pixelsPerBase;

        const originalContextInterval =
          curFetchRegionNav.getContextCoordinates();
        const expandedContextInterval = curVisRegion.getContextCoordinates();

        const leftBaseDiff =
          originalContextInterval.start - expandedContextInterval.start;
        const rightBaseDiff =
          expandedContextInterval.end - originalContextInterval.end;

        const leftExtraPixels = leftBaseDiff * pixelsPerBase;
        const rightExtraPixels = rightBaseDiff * pixelsPerBase;

        const newVisData = {
          visWidth:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? expandedWidth - rightExtraPixels
              : expandedWidth,
          visRegion: curVisRegion,
          viewWindow:
            selectedRegionSet &&
            bpRegionSize.current ===
              curGenomeConfig.current.navContext._totalBases
              ? new OpenInterval(0, expandedWidth - rightExtraPixels)
              : new OpenInterval(
                  leftExtraPixels,
                  expandedWidth - rightExtraPixels,
                ),
          viewWindowRegion: curFetchRegionNav,
        };

        curTrackState.xDist = newXDist;
        if (curTrackState["visData"]) {
          curTrackState.visData = newVisData;
        }
        if (
          "genomicFetchCoord" in
          globalTrackState.current.trackStates[id].trackState
        ) {
          curTrackState.genomicFetchCoord = {};
          curTrackState.genomicFetchCoord[`${curTrackState.primaryGenName}`] =
            {};
          curTrackState.genomicFetchCoord[
            `${curTrackState.primaryGenName}`
          ].primaryVisData = _.cloneDeep(newVisData);
        }
        globalTrackState.current.trackStates[id].trackState = curTrackState;
      }

      basePerPixel.current = bpRegionSize.current / windowWidthRef.current;
      pixelPerBase.current = windowWidthRef.current / bpRegionSize.current;

      const rootForResize = scrollRootRef.current;
      const effDragXOldWidth =
        scrollPanEnabled && rootForResize && !needScrollReset.current
          ? dragXBase.current -
            (rootForResize.scrollLeft -
              scrollRunwayWindows * prevStateWindowWidth)
          : dragX.current;
      const scaledDragX =
        effDragXOldWidth * (newWindowWidth / prevStateWindowWidth);
      dragX.current = scaledDragX;
      if (scrollPanEnabled) {
        dragXBase.current = scaledDragX;
        needScrollReset.current = true;
        scrollFastRef.current = false;
        pendingDrawRef.current = null;
      }

      (leftStartCoord.current - curGenomeConfig.current.defaultRegion.start) *
        pixelPerBase.current;
      for (let i = 0; i < rightSectionSize.current.length; i++) {
        rightSectionSize.current[i] = windowWidthRef.current;
      }
      for (let i = 0; i < leftSectionSize.current.length; i++) {
        leftSectionSize.current[i] = windowWidthRef.current;
      }

      const widthRem = panRemainder(dragX.current, windowWidthRef.current);
      const newViewWindow =
        side.current === "right"
          ? new OpenInterval(
              -(widthRem + -windowWidthRef.current),
              -(widthRem + -windowWidthRef.current) + windowWidthRef.current,
            )
          : new OpenInterval(
              windowWidthRef.current * 3 - (widthRem + windowWidthRef.current),
              windowWidthRef.current * 3 - widthRem,
            );

      globalTrackState.current.viewWindow = newViewWindow;
      if (hasGenomeAlign.current) {
        if (basePerPixel.current < 10 || hasPangenome.current) {
          useFineModeNav.current = true;
        } else {
          useFineModeNav.current = false;
        }

        deleteCache();

        queueRegionToFetch(dataIdx.current);
        const tmpArr = [...trackComponents];
        setTrackComponents(tmpArr);
      } else {
        for (const key in trackManagerState.current.caches) {
          const curTrack = trackManagerState.current.caches[key];
          trackToDrawId[key] = false;
          for (const cacheDataIdx in curTrack) {
            if (isInteger(cacheDataIdx)) {
              if (
                "xvalues" in trackManagerState.current.caches[key][cacheDataIdx]
              ) {
                delete trackManagerState.current.caches[key][cacheDataIdx]
                  .xvalues;
              }
              if (
                "placeFeature" in
                trackManagerState.current.caches[key][cacheDataIdx]
              ) {
                delete trackManagerState.current.caches[key][cacheDataIdx]
                  .placeFeature;
              }
            }
          }
        }
        const tmpArr = [...trackComponents];

        setTrackComponents(tmpArr);
        checkDrawData({
          curDataIdx: dataIdx.current,
          isInitial: 0,
          trackToDrawId,
        });
      }
      let highlightElement = createHighlight(highlights);
      setHighLightElements([...highlightElement]);
      parentRectCache.current = null;
    }
  }
  // MARK: viewWindowConfig
  function aggViewWindowData(
    viewWindow,
    fetchDataIdx,
    tracksToDraw: any = undefined,
    useCurRegionAggData: boolean = false,
  ) {
    if (
      viewWindow &&
      fetchDataIdx !== undefined &&
      fetchDataIdx !== null &&
      fetchDataIdx === dataIdx.current
    ) {
      const trackDataObj: Array<any> = [];
      const trackToDrawId = tracksToDraw
        ? tracksToDraw
        : Object.entries(trackManagerState.current.caches).reduce(
            (acc: { [key: string]: any }, [k, v]: [string, any]) => {
              if (v && v.usePrimaryNav) acc[k] = false;
              return acc;
            },
            {},
          );
      let primaryVisData;

      for (let key in trackToDrawId) {
        const cacheTrackData = trackManagerState.current.caches[key];

        const curTrackModel = getTrackModelById(key);
        let configOptions;
        if (
          cacheTrackData["error"] ||
          !trackOptionMap[`${cacheTrackData.trackType}`]
        ) {
          continue;
        }
        if (
          cacheTrackData.trackType in
          {
            hic: "",
            longrange: "",
            biginteraction: "",
            dynamichic: "",
            dynamiclongrange: "",
          }
        ) {
          trackToDrawId[key] = false;
          continue;
        }
        if (
          trackManagerState.current.globalConfig &&
          key in trackManagerState.current.globalConfig
        ) {
          configOptions =
            trackManagerState.current.globalConfig[key].configOptions;
        } else {
          if (curTrackModel) {
            configOptions = {
              ...trackOptionMap[`${cacheTrackData.trackType}`].defaultOptions,
              ...curTrackModel.options,
            };
          }
        }

        if (!configOptions) {
          continue;
        }

        let combinedData: any = [];
        let hasData = true;

        let currIdx = fetchDataIdx + 1;
        // combine data from view region and adjacent regions using dataIdx
        if (configOptions?.group && !cacheTrackData?.usePrimaryNav) {
          if (cacheTrackData[fetchDataIdx]?.dataCache) {
            combinedData.push(cacheTrackData[fetchDataIdx]);
          } else {
            hasData = false;
          }
        } else {
          for (let i = 0; i < 3; i++) {
            if (cacheTrackData[currIdx]?.dataCache) {
              combinedData.push(cacheTrackData[currIdx]);
            } else {
              hasData = false;
              break;
            }
            currIdx--;
          }
        }

        if (hasData) {
          const trackState = {
            ...globalTrackState.current.trackStates[fetchDataIdx].trackState,
          };
          let visRegion;

          if (cacheTrackData.trackType !== "genomealign") {
            primaryVisData =
              trackState.genomicFetchCoord[trackState.primaryGenName]
                .primaryVisData;
            visRegion = !cacheTrackData.usePrimaryNav
              ? trackState.genomicFetchCoord[
                  trackManagerState.current.caches[key].queryGenome
                ].queryRegion
              : primaryVisData.visRegion;

            if (typeof visRegion === "object") {
              visRegion = objToInstanceAlign(visRegion);
            }

            trackDataObj.push({
              id: key,
              data: combinedData,
              visRegion: visRegion,
              visWidth: primaryVisData.visWidth
                ? primaryVisData.visWidth
                : windowWidthRef.current * 3,
              configOptions,
              usePrimaryNav: cacheTrackData.usePrimaryNav,
              trackModel: curTrackModel,
            });
          }

          trackToDrawId[key] = false;
        }
      }
      // TO-DO so far only group primary nav tracks, not track that align to secondary genome align, or nonprimary with primary

      const groupScale = groupManager.getGroupScale(
        trackDataObj,
        primaryVisData && primaryVisData.visWidth
          ? primaryVisData.visWidth
          : windowWidthRef.current * 3,
        viewWindow,
        fetchDataIdx,
        trackManagerState,
        useCurRegionAggData,
      );

      globalTrackState.current.trackStates[fetchDataIdx].trackState[
        "groupScale"
      ] = globalTrackState.current.trackStates[fetchDataIdx].trackState[
        "groupScale"
      ]
        ? {
            ...globalTrackState.current.trackStates[fetchDataIdx].trackState[
              "groupScale"
            ],
            ...groupScale,
          }
        : groupScale;

      return trackToDrawId;
    } else {
      return {};
    }
  }

  // MARK: useeffects_____________________________________________________________

  useEffect(() => {
    if (highlights && initialLoad.current === false) {
      let highlightElement = createHighlight(highlights);
      setHighLightElements([...highlightElement]);
    }
  }, [highlights]);

  // MARK: [tracks]

  useEffect(() => {
    if (!initialLoad.current && tracks && tracks.length === 0) {
      setTrackComponents([]);
    } else if (
      (!initialLoad.current &&
        tracks &&
        !tracks.every((item) => item.waitToUpdate)) ||
      (initialLoad.current &&
        tracks.every((item) => item.changeConfigInitial)) ||
      (initialLoad.current &&
        tracks.length > 0 &&
        trackManagerState.current.tracks.length === 0)
    ) {
      const filteredTracks = tracks.filter(
        (trackModel) => trackModel.type !== "g3d",
      );
      for (let i = 0; i < filteredTracks.length; i++) {
        filteredTracks[i]["changeConfigInitial"] = false;
      }
      const tracksInView = [...trackComponents.map((item) => item.trackModel)];

      if (!arraysHaveSameTrackModels(filteredTracks, tracksInView)) {
        const newGenomealignTracks = filteredTracks.filter((item) =>
          isLayoutTrackType(item.type),
        );
        const genomealignTracksInView = tracksInView.filter((item) =>
          isLayoutTrackType(item.type),
        );
        if (
          !arraysHaveSameTrackModels(
            newGenomealignTracks,
            genomealignTracksInView,
          )
        ) {
          deleteCache();

          if (
            newGenomealignTracks.length === 0 &&
            genomealignTracksInView.length > 0
          ) {
            for (let key in globalTrackState.current.trackStates) {
              const allTrackState = globalTrackState.current.trackStates[key];
              for (let key2 in allTrackState) {
                const trackState = allTrackState[key2];
                if (trackState["genomicFetchCoord"]) {
                  trackState.genomicFetchCoord[
                    `${curGenomeConfig.current?.genome.getName()}`
                  ]["primaryVisData"] = _.cloneDeep(
                    globalTrackState.current.trackStates[key].trackState
                      .visData,
                  );
                  const newGenomicFetchCoord = {
                    [curGenomeConfig.current?.genome.getName()]: _.cloneDeep(
                      trackState.genomicFetchCoord[
                        `${curGenomeConfig.current?.genome.getName()}`
                      ],
                    ),
                  };

                  trackState.genomicFetchCoord = newGenomicFetchCoord;
                }
              }
            }
          }
        }
        const newTrackId: { [key: string]: any } = {};
        for (const trackModel of filteredTracks) {
          newTrackId[`${trackModel.id}`] = {};
        }
        // check if a track inside trackmanager was deleted
        for (const key in trackManagerState.current.caches) {
          if (!(key in newTrackId)) {
            delete trackManagerState.current.caches[key];
          }
        }

        const newTrackComponents: Array<any> = [];

        const newAddedTrackModel: Array<any> = [];
        let checkHasGenAlign = false;
        for (let i = 0; i < filteredTracks.length; i++) {
          const curTrackModel = filteredTracks[i];

          let foundComp = false;

          // find tracks already in view
          for (let trackComponent of trackComponents) {
            if (trackComponent.trackModel.id === curTrackModel.id) {
              if (curTrackModel.type === "g3d") {
                continue;
              } else {
                if (isLayoutTrackType(trackComponent.trackModel.type)) {
                  checkHasGenAlign = true;
                }
                newTrackComponents.push(trackComponent);
              }

              foundComp = true;
            }
          }
          // if not in view this means that this is the new track that was added.
          if (!foundComp) {
            newAddedTrackModel.push(curTrackModel);
            if (isLayoutTrackType(curTrackModel.type)) {
              checkHasGenAlign = true;
            }

            //create initial state for the new track, give it all the prevregion trackstate, and trigger fetch by updating trackcomponents

            const newLegendRef = createRef();

            curTrackModel["legendWidth"] = legendWidth;

            newTrackComponents.push({
              trackIdx: i,
              id: curTrackModel.id,
              component: TrackFactory,

              legendRef: newLegendRef,
              trackModel: curTrackModel,
            });
            // completedFetchedRegion.current.done[curTrackModel.id] = false;
            initTrackFetchCache(curTrackModel);
          }
        }

        if (!checkHasGenAlign) {
          useFineModeNav.current = false;
          hasGenomeAlign.current = false;
        }
        hasPangenome.current = filteredTracks.some(
          (track) => track.type === PANGENOME_TRACK_TYPE,
        );

        trackManagerState.current.tracks = filteredTracks;

        setTrackComponents(newTrackComponents);
        queueRegionToFetch(dataIdx.current);
        onTracksChange(filteredTracks);
      } else {
        selectedTracks.current = {};
        // for options that don't need to redraw tracks, select, legend font color, reorder
        const newTrackComponents: Array<any> = [];

        let needToToUpdate = false;

        for (let i = 0; i < filteredTracks.length; i++) {
          const curTrackModel = filteredTracks[i];
          if (curTrackModel.id !== trackComponents[i].trackModel.id) {
            needToToUpdate = true;
          }
          if (
            curTrackModel.isSelected &&
            !selectedTracks?.current[`${curTrackModel.id}`]
          ) {
            selectedTracks.current[curTrackModel.id] = "";
            needToToUpdate = true;
          }
          // find tracks already in view

          for (let j = 0; j < trackComponents.length; j++) {
            const trackComponent = trackComponents[j];

            if (trackComponent.trackModel.id === curTrackModel.id) {
              if (
                trackComponent.trackModel.isSelected !==
                  curTrackModel.isSelected ||
                trackComponent.trackModel?.options?.legendFontColor !==
                  curTrackModel.options?.legendFontColor ||
                trackComponent.trackModel?.options?.label !==
                  curTrackModel.options?.label ||
                i !== j
              ) {
                trackComponent.trackModel = curTrackModel;

                needToToUpdate = true;
              }

              newTrackComponents.push(trackComponent);
            }
          }
        }

        if (needToToUpdate) {
          trackManagerState.current.tracks = filteredTracks;
          setTrackComponents(newTrackComponents);
        }

        if (filteredTracks.length === 0) {
          setTrackComponents([]);
          trackManagerState.current.tracks = [];
          return;
        }
      }
      addTermToMetaSets(filteredTracks);
    }
  }, [tracks]);
  // MARK: width, regions
  useEffect(() => {
    if (userViewRegion && !initialLoad.current && curGenomeConfig.current) {
      if (trackComponents) {
        const updatedGenomeConfig = _.cloneDeep(curGenomeConfig.current);
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          userViewRegion._startBase!,
          userViewRegion._endBase!,
        );
        updatedGenomeConfig.navContext = userViewRegion._navContext;
        curGenomeConfig.current = updatedGenomeConfig;
        trackSizeChange();

        cancelAnimationFrame(frameID.current);
        frameID.current = requestAnimationFrame(() => {
          if (scrollPanEnabled) {
            if (needScrollReset.current) {
              needScrollReset.current = false;
              resetScrollToCenter();
            } else {
              applyScrollTransforms();
            }
            return;
          }
          if (trackWrapperRef.current) {
            trackWrapperRef.current.style.transform = `translate3d(${dragX.current}px, 0, 0)`;
            trackWrapperRef.current
              .querySelectorAll(".Track-border-container")
              .forEach((border) => {
                (border as HTMLElement).style.transform =
                  `translate3d(${-dragX.current}px, 0, 0)`;
              });
          }

          trackComponents.forEach((component) => {
            if (component.legendRef.current) {
              (component.legendRef.current as HTMLElement).style.transform =
                `translate3d(${-dragX.current}px, 0, 0)`;
            }
          });
        });
      }
    }
  }, [windowWidthRef.current]);

  useEffect(() => {
    if (!initialLoad.current) {
      const updatedGenomeConfig = _.cloneDeep(genomeConfig);
      if (userViewRegion) {
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          userViewRegion._startBase!,
          userViewRegion._endBase!,
        );
        updatedGenomeConfig.navContext = userViewRegion._navContext;
      } else {
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          viewRegion._startBase,
          viewRegion._endBase,
        );
        updatedGenomeConfig.navContext = viewRegion._navContext;
      }
      curGenomeConfig.current = updatedGenomeConfig;

      preload.current = true;
      refreshState();
      initializeTracks();
    }
  }, [viewRegion]);

  useEffect(() => {
    // when we change states through history or redoundo, the currentState.limit is should be the same size
    // if size is different then new state are being added when not changed directly by the user
    if (
      currentState &&
      !initialLoad.current &&
      stateSize.current === currentState.limit
    ) {
      // this check current index of the state, should only change when its different from the prev index
      if (currentState.index !== stateIdx.current) {
        const updatedGenomeConfig = _.cloneDeep(genomeConfig);
        updatedGenomeConfig.defaultRegion = new OpenInterval(
          userViewRegion._startBase!,
          userViewRegion._endBase!,
        );
        updatedGenomeConfig.navContext = userViewRegion._navContext;
        curGenomeConfig.current = updatedGenomeConfig;

        preload.current = true;
        refreshState();
        initializeTracks();
      }
    }
    stateSize.current = currentState.limit;
    stateIdx.current = currentState.index;
  }, [currentState]);

  useEffect(() => {
    const toolbarContainer = document.getElementById("toolbar-container");
    if (toolbarContainer) {
      toolbarContainer.style.visibility = configMenu ? "hidden" : "visible";
    }
  }, [configMenu]);

  // MARK: viewWIndow useeffect
  useEffect(() => {
    if (viewWindowConfigData.current) {
      if (dataIdx.current === viewWindowConfigData.current.dataIdx) {
        // fetch and redraw every on every view change for only genomealign !useFine and its secondary genome tracks
        if (hasGenomeAlign.current && !useFineModeNav.current) {
          const trackToFetch: Array<TrackModel> = [];
          const dataToFetchArr: any = [];
          const genomeAlignTracks: Array<TrackModel> = [];
          const trackState =
            viewWindowConfigData.current.dataIdx in
            globalTrackState.current.trackStates
              ? globalTrackState.current.trackStates[
                  viewWindowConfigData.current.dataIdx
                ].trackState
              : "";

          for (const key in trackManagerState.current.caches) {
            const trackCache = trackManagerState.current.caches[key];
            const curtrackModel = getTrackModelById(key);
            if (trackCache.trackType === "genomealign") {
              genomeAlignTracks.push(curtrackModel);
            } else if (!trackCache.usePrimaryNav) {
              if (
                trackManagerState.current.caches[key][
                  viewWindowConfigData.current.dataIdx
                ]?.dataCache
              ) {
                delete trackManagerState.current.caches[key][
                  viewWindowConfigData.current.dataIdx
                ].dataCache;
              }
              trackToFetch.push(curtrackModel);
            }
          }

          let genomeFeatureSegment: Array<FeatureSegment> =
            curGenomeConfig.current?.navContext.getFeaturesInInterval(
              viewWindowConfigData.current.contextNavCoord.start,
              viewWindowConfigData.current.contextNavCoord.end,
            );

          const regionLoci = genomeFeatureSegment.map((item, _index) =>
            item.getLocus(),
          );

          const genName = curGenomeConfig.current?.genome.getName();
          dataToFetchArr.push({
            primaryGenName: genName,
            trackModelArr: trackToFetch,
            visData: trackState.visData
              ? trackState.visData
              : trackState.genomicFetchCoord
                ? trackState.genomicFetchCoord[`${genName}`].primaryVisData
                : "",
            genomicLoci: regionLoci,
            visRegion: trackState.visRegion
              ? trackState.visRegion
              : trackState.genomicFetchCoord
                ? trackState.genomicFetchCoord[`${genName}`].primaryVisData
                    .visRegion
                : "",
            regionExpandLoci: trackState.regionExpandLoci,
            useFineModeNav: useFineModeNav.current,
            windowWidth: windowWidthRef.current,
            bpRegionSize: bpRegionSize.current,
            trackDataIdx: viewWindowConfigData.current.dataIdx,
            missingIdx: viewWindowConfigData.current.dataIdx,
          });

          enqueueGenomeAlignMessage({
            trackToFetch: genomeAlignTracks,
            visData: trackState.visData
              ? trackState.visData
              : trackState.genomicFetchCoord
                ? trackState.genomicFetchCoord[`${genName}`].primaryVisData
                : "",
            genomicLoci: trackState.regionLoci,
            viewWindowGenomicLoci: regionLoci,
            primaryGenName: genName,
            trackModelArr: genomeAlignTracks,
            regionExpandLoci: trackState.regionExpandLoci,
            useFineModeNav: useFineModeNav.current,
            windowWidth: windowWidthRef.current,
            bpRegionSize: bpRegionSize.current,
            fetchAfterGenAlignTracks: dataToFetchArr,
            trackDataIdx: viewWindowConfigData.current.dataIdx,
            missingIdx: viewWindowConfigData.current.dataIdx,
            dragX: getDragX(),
            fetchNewRegion: false,
          });
        }
        //__________________________________________________________

        const curTracksToDrawId = {};

        let aggGroup = {};
        for (let key in trackManagerState.current.caches) {
          const globalConfig = trackManagerState.current.globalConfig;
          const cache = trackManagerState.current.caches[key];
          if (globalConfig && key in globalConfig) {
            const curConfigOptions = globalConfig[key].configOptions;

            if (curConfigOptions.group) {
              aggGroup[key] = false;
            }

            if (
              cache.trackType === "geneannotation" ||
              cache.trackType === "refbed" ||
              cache.trackType in numericalTracks ||
              cache.trackType === "matplot" ||
              cache.trackType === "dynamic" ||
              cache.trackType === "dynamichic" ||
              cache.trackType === "dynamiclongrange" ||
              interactionTracks.has(cache.trackType) ||
              curConfigOptions?.displayMode === "density" ||
              (cache.trackType === "genomealign" && !useFineModeNav.current) ||
              /* The pangenome's legends follow the window (PLAN-legend.md). */
              (cache.trackType === PANGENOME_TRACK_TYPE &&
                pangenomeViewRef.current.mode === "linear") ||
              ((cache.trackType === "vcf" || cache.trackType === "modbed") &&
                curConfigOptions?.displayMode === "auto" &&
                bpRegionSize.current > 100000)
            ) {
              curTracksToDrawId[key] = false;
            }
          }
        }
        if (Object.keys(aggGroup).length > 0) {
          aggViewWindowData(
            viewWindowConfigData.current.viewWindow,
            viewWindowConfigData.current.dataIdx,
            aggGroup,
            true,
          );
        }
        if (Object.keys(curTracksToDrawId).length > 0) {
          setViewWindowConfigChange({
            viewWindow: viewWindowConfigData.current.viewWindow,
            groupScale:
              globalTrackState.current.trackStates[dataIdx.current].trackState[
                "groupScale"
              ],
            trackToDrawId: curTracksToDrawId,
            curDataIdx: viewWindowConfigData.current.dataIdx,
          });
        }
      }
    }
  }, [viewWindowConfigData.current]);
  function checkOutsideClick() {
    if (Object.keys(selectedTracks.current).length > 0) {
      onTrackUnSelect();
      onTracksChange(_.cloneDeep(trackManagerState.current.tracks));
      setConfigMenu(null);
    }
  }
  function handleOutsideConfigClick() {
    if (configMenu) {
      setConfigMenu(null);
    }
  }

  /* The pangenome the graph panel draws: the graph tracks' database and
     reference sample (every row of a pangenome holds the same). */
  const graphTrackOptions: any = isPangenome
    ? tracks.find((track: any) => track.type === PANGENOME_TRACK_TYPE)?.options
    : null;
  const graphPanelKey = graphTrackOptions?.database
    ? JSON.stringify([
        graphTrackOptions.database,
        graphTrackOptions.url ?? null,
        graphTrackOptions.sample,
        graphTrackOptions.range ?? null,
      ])
    : "";
  const graphPanelOf = useMemo(() => {
    if (!graphPanelKey) return null;
    const [database, url, sample, range] = JSON.parse(graphPanelKey);
    return { database, url: url ?? undefined, sample, range: range ?? undefined };
  }, [graphPanelKey]);

  // MARK: render________________________________________
  const content = (
    <div
      style={{
        backgroundColor: "var(--bg-color)",
        paddingLeft: "18px",
        marginBottom: "10px",
      }}
    >
      {/* In the pangenome view the graph panel is the navigator (the user,
          2026-12-24: "this will basically replaced the genome navigator in
          pangenome view"). */}
      {windowWidthRef.current > 0 && userViewRegion && showGenomeNav && !graphPanelOf && (
        <GenomeNavigator
          selectedRegion={userViewRegion}
          genomeConfig={genomeConfig}
          windowWidth={windowWidthRef.current + columnWidth}
          onRegionSelected={onRegionSelected}
        />
      )}
      {/* Shown and hidden as the genome navigator is: it has no switch of its own (the
          user, 2026-12-26). */}
      {graphPanelOf && showGenomeNav && windowWidthRef.current > 0 && userViewRegion && (
        <GraphPanel
          pangenome={graphPanelOf}
          width={windowWidthRef.current}
          legendWidth={columnWidth}
          darkTheme={darkTheme}
          getView={graphPanelView}
          onSelect={(contig, start, end) =>
            commitPangenomeRegion(start, end, contig)
          }
          scrollRoot={scrollRootRef}
        />
      )}
      <OutsideClickDetector onOutsideClick={checkOutsideClick}>
        {showToolBar === true ? (
          <div
            style={{
              backgroundColor: "var(--bg-color)",
              width: `${windowWidthRef.current + columnWidth}px`,
              marginTop: padding / 3,
              marginBottom: padding / 3,
              display: "flex",
              /* Sized by GenomeRoot's width, as padding is: the same row
                 wraps the same way with or without a legend column. */
              flexDirection: windowWidth <= 600 ? "column" : "row",
              alignItems: windowWidth <= 600 ? "stretch" : "center",
              justifyContent: "end",
            }}
          >
            <div
              style={{
                display: "flex",
                width: "100%",
                alignItems: "center",
                justifyContent: "start",
                flexWrap: windowWidth <= 1080 ? "wrap" : "nowrap",
              }}
            >
              <div
                style={{
                  display: "flex",
                  position: "relative",
                  zIndex: 999,
                }}
              >
                <div style={{ position: "relative" }}>
                  {Toolbar.toolbar ? (
                    <Toolbar.toolbar
                      highlights={highlights}
                      onNewRegionSelect={
                        !onNewRegionSelect ? () => {} : onNewRegionSelect
                      }
                      windowWidth={windowWidth}
                      buttonPadding={padding / 2}
                    />
                  ) : (
                    ""
                  )}
                </div>
              </div>
              {/* TESTING no-sync (start) */}
              <button
                type="button"
                aria-pressed={noSync}
                title="Testing: turn syncScrollState off, so panning updates neither the region nor the band"
                onClick={() => setNoSync(!noSync)}
                className="rounded-xs px-2 py-0.5 mx-1 cursor-pointer transition-colors"
                style={{
                  fontSize: `${Math.max(12, fontSize - 1)}px`,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  border: noSync ? "1px solid #b45309" : "1px dashed #d1d5db",
                  backgroundColor: noSync ? "#fffbeb" : "transparent",
                  color: noSync ? "#b45309" : "var(--font-color)",
                }}
              >
                No sync
              </button>
              {/* TESTING no-sync (end) */}
              <span
                style={{ width: "1px" }}
                className="self-stretch bg-gray-300 dark:bg-gray-600"
              />
              {isPangenome && (
                <PangenomeViewSwitch
                  mode={pangenomeView}
                  onChange={setPangenomeView}
                  fontSize={fontSize}
                  basePerPixel={basePerPixel.current}
                  gaps={showGaps}
                  onGaps={setShowGaps}
                  tubeGrouping={tubeGrouping}
                  onTubeGrouping={setTubeGrouping}
                  variantGrouping={variantGrouping}
                  onVariantGrouping={setVariantGrouping}
                />
              )}
              {!isPangenome && userViewRegion && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  <div
                    className="bg tool-element"
                    style={{
                      display: "flex",
                      paddingLeft: padding - 2,
                      paddingRight: 6,
                      alignItems: "center",
                      flexShrink: 0,
                      fontStyle: "italic",
                    }}
                  >
                    <p
                      style={{
                        backgroundColor: "var(cd --bg-color)",
                        color: "var(--font-color)",
                        fontSize: `${Math.max(13, fontSize)}px`,
                        margin: 0,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {niceBpCount(
                        trackManagerState.current.viewRegion.getWidth(),
                      )}{" "}
                      in {Math.round(windowWidthRef.current)}px, 1px equals{" "}
                      {niceBpCount(basePerPixel.current, true)}
                    </p>
                  </div>
                </div>
              )}

              {!isPangenome && (
                <div style={{ display: "flex", alignItems: "center" }}>
                  <div className="MetadataHeader-button" style={{}}>
                    <button
                      onClick={() => setIsShowingEditMenu(!isShowingEditMenu)}
                      className="flex items-center rounded-xs px-1"
                      style={{
                        border: isShowingEditMenu
                          ? "1px solid #1e40af"
                          : "1px solid #1d4ed8",
                        backgroundColor: "#eff6ff",
                        color: isShowingEditMenu ? "#1d4ed8" : "#2563eb",
                        transition: "all 0.2s",
                      }}
                      title="Metadata options"
                    >
                      <span className="text-xs">Metadata</span>
                      <div
                        style={{
                          display: "flex",
                          transform: isShowingEditMenu
                            ? "rotate(90deg)"
                            : "rotate(0deg)",
                          transition: "transform 0.2s",
                        }}
                      >
                        <ChevronRightIcon />
                      </div>
                    </button>
                    <div>
                      <MetadataSelectionMenu
                        terms={metaSets.terms}
                        style={
                          isShowingEditMenu ? undefined : { display: "none" }
                        }
                        onNewTerms={onNewTerms}
                        suggestedMetaSets={metaSets.suggestedMetaSets}
                        onRemoveTerm={onRemoveTerm}
                        tracks={trackManagerState.current.tracks}
                        onTracksChange={(updatedTracks) => {
                          const asTrackModels = updatedTracks.map((t: any) =>
                            t instanceof TrackModel ? t : new TrackModel(t),
                          );
                          trackManagerState.current.tracks = asTrackModels;
                          onTracksChange(asTrackModels);
                          addTermToMetaSets(asTrackModels);

                          setTrackComponents((prev) =>
                            prev.map((component) => ({
                              ...component,
                              trackModel:
                                asTrackModels.find(
                                  (t: any) => t.id === component.trackModel.id,
                                ) ?? component.trackModel,
                            })),
                          );
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",

                marginTop: windowWidth <= 1080 ? padding / 2 : 0,
              }}
            >
              <MetadataHeader
                terms={metaSets.terms}
                onNewTerms={onNewTerms}
                suggestedMetaSets={metaSets.suggestedMetaSets}
                onRemoveTerm={onRemoveTerm}
                windowWidth={windowWidth}
                fontSize={Math.max(14, fontSize)}
                padding={padding}
                tracks={trackManagerState.current.tracks}
                termValues={metaSets.termValues}
                onTermValueClick={onColorBoxClick}
              />
            </div>
          </div>
        ) : (
          ""
        )}

        <div
          style={{
            display: "flex",
            flexDirection: "row",
            outline: "1px solid #9AA6B2",

            width: `${windowWidthRef.current + columnWidth}px`,
            /* The pangenome view clips the sides and the top as before,
               the box's outline kept, and lets the room under the last
               track show below the bottom line (the scroll root's
               negative margin below): a clip-path, since overflow hidden
               on the sides would hide the bottom too. */
            ...(isPangenome
              ? { overflow: "visible" as const, clipPath: `inset(-1px -1px -${OUTLINE_ROOM}px -1px)` }
              : { overflowX: "hidden" as const, overflowY: "hidden" as const }),
          }}
        >
          <div
            onPointerDown={handleMouseDown}
            ref={block}
            style={{
              display: "flex",
              flexDirection: "column",
              position: "relative",
              cursor: (() => {
                switch (tool.tool) {
                  case Tool.Reorder:
                    return "ns-resize";
                  case Tool.Highlight:
                    return "ew-resize";
                  case Tool.Zoom:
                    return "zoom-in";

                  default:
                    if (dragOn.current) {
                      return "pointer";
                    }
                    return "";
                }
              })(),
            }}
          >
            <div ref={horizontalLineRef} className="horizontal-line" />
            <div ref={verticalLineRef} className="vertical-line" />

            <div
              ref={scrollPanEnabled ? scrollRootRef : undefined}
              data-eg-scroll-root={scrollPanEnabled ? "" : undefined}
              onScroll={scrollPanEnabled ? handleBandScroll : undefined}
              style={{
                display: "flex",
                flexDirection: "row",

                width: `${windowWidthRef.current + columnWidth}px`,
                ...(scrollPanEnabled
                  ? {
                      overscrollBehaviorX: "contain" as const,
                      scrollbarWidth: "none" as const,
                      direction: "ltr" as const,
                    }
                  : {}),
                /* In the pangenome view the room under the last track (the
                   track wrapper's padding) hangs below the box's bottom
                   line instead of standing inside it: no gap under the
                   tracks, and an outline there reaches past the line (the
                   user, 2026-12-09: "i want no gaps, and the highlight can
                   extend pass the bottom line"). */
                ...(isPangenome ? { marginBottom: -OUTLINE_ROOM } : {}),
              }}
            >
              {trackComponents ? (
                <div
                  ref={trackWrapperRef}
                  onClick={handleOutsideConfigClick}
                  /* In the pangenome view room under the last track for
                     the outline round a bar there (AeroOutline.tsx): inside
                     the scroll root, which clips, and below the box's bottom
                     line, since the scroll root's margin takes it back
                     (2026-12-09; inside the line, a gap, until then). */
                  style={isPangenome ? { paddingBottom: OUTLINE_ROOM } : undefined}
                >
                  <SortableList
                    items={trackComponents}
                    onChange={handleReorder}
                    renderItem={(item) => (
                      <SortableList.Item
                        id={item.id}
                        onMouseDown={(event) =>
                          handleShiftSelect(event, item.id)
                        }
                        onContextMenu={(event) => handleRightClick(event, item)}
                        selectedTool={selectedTool}
                      >
                        <div
                          key={item.id}
                          style={{
                            width: scrollPanEnabled
                              ? `${(scrollRunwayWindows * 2 + 1) * windowWidthRef.current + columnWidth}px`
                              : `${windowWidthRef.current + columnWidth}px`,
                            position: "relative",
                            ...(pangenomeView !== "linear" &&
                            item.trackModel.type === PANGENOME_TRACK_TYPE &&
                            item.trackModel.options?.part &&
                            item.trackModel.options.part !== GRAPH_PART
                              ? { display: "none" }
                              : {}),
                          }}
                        >
                          {/* when selected we want to display an animated border, to do this we have a empty, noninteractable component above our 
                            track component, if we dont do this, the border will try to align with the track which has a difererent width from the view causing err.
                            */}
                          {item.trackModel.isSelected ? (
                            <div
                              className="Track-border-container Track-selected-border"
                              style={
                                scrollPanEnabled
                                  ? {
                                      width: `${windowWidthRef.current + columnWidth}px`,
                                      right: "auto",
                                    }
                                  : undefined
                              }
                            ></div>
                          ) : (
                            <div
                              className="Track-border-container"
                              style={
                                scrollPanEnabled
                                  ? {
                                      width: `${windowWidthRef.current + columnWidth}px`,
                                      right: "auto",
                                    }
                                  : undefined
                              }
                            ></div>
                          )}

                          <item.component
                            id={item.trackModel.id}
                            trackModel={item.trackModel}
                            legendRef={item.legendRef}
                            bpRegionSize={bpRegionSize.current}
                            useFineModeNav={useFineModeNav.current}
                            basePerPixel={basePerPixel.current}
                            side={side.current}
                            windowWidth={windowWidthRef.current}
                            genomeConfig={curGenomeConfig.current}
                            dataIdx={dataIdx.current}
                            setShow3dGene={setShow3dGene}
                            isThereG3dTrack={isThereG3dTrack}
                            dragX={dragX.current}
                            signalTrackLoadComplete={signalTrackLoadComplete}
                            sentScreenshotData={sentScreenshotData}
                            newDrawData={draw}
                            trackManagerState={trackManagerState}
                            globalTrackState={globalTrackState}
                            isScreenShotOpen={isScreenShotOpen}
                            highlightElements={highlightElements}
                            viewWindowConfigChange={viewWindowConfigChange}
                            metaSets={metaSets}
                            onColorBoxClick={onColorBoxClick}
                            userViewRegion={userViewRegion}
                            messageData={messageData}
                            Toolbar={Toolbar}
                            handleRetryFetchTrack={handleRetryFetchTrack}
                            onBandDrawn={onBandDrawn}
                            initialLoad={initialLoad}
                            selectedRegionSet={selectedRegionSet}
                            legendWidth={legendWidth}
                            columnWidth={columnWidth}
                            legendInside={legendInside}
                            pangenomeView={isPangenome}
                            pangenomeGaps={
                              isPangenome && showGaps && pangenomeView === "linear"
                            }
                            onConfigChange={onConfigChange}
                          />
                        </div>
                      </SortableList.Item>
                    )}
                  />

                  {highlightElements.length > 0 && (
                    <div
                      style={{
                        position: "absolute",
                        top: 0,
                        left: columnWidth,
                        width: windowWidthRef.current,
                        height: "100%",
                        pointerEvents: "none",
                        // keep highlight bands under the TrackLegend (zIndex 2)
                        // while still painting over the track data (auto z-index)
                        zIndex: 1,
                      }}
                    >
                      {highlightElements.map((item, index) => {
                        if (!item.display) return null;
                        return (
                          <div
                            key={index}
                            style={{
                              position: "absolute",
                              backgroundColor: item.color,
                              top: 0,
                              height: "100%",
                              left: 0,
                              transform: `translateX(${item.xPos}px)`,
                              width: item.width,
                              pointerEvents: "none",
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                ""
              )}

              <div
                style={{
                  display: "flex",
                  position: "absolute",

                  zIndex: 10,
                }}
              >
                {selectedTool &&
                selectedTool.isSelected &&
                (selectedTool.title === Tool.Highlight ||
                  selectedTool.title === Tool.Zoom) ? (
                  <SelectableGenomeArea
                    selectableRegion={curViewWindowRegion}
                    dragLimits={
                      new OpenInterval(
                        columnWidth,
                        windowWidthRef.current + columnWidth,
                      )
                    }
                    xOffset={
                      -(
                        panRemainder(getDragX(), windowWidthRef.current) -
                        (side.current === "left" ? windowWidthRef.current : 0)
                      )
                    }
                    onRegionSelected={onRegionSelected}
                    selectedTool={selectedTool}
                  >
                    <div
                      style={{
                        height: block.current
                          ? block.current?.getBoundingClientRect().height
                          : 0,
                        zIndex: 3,
                        width: `${windowWidthRef.current + columnWidth}px`,
                      }}
                    ></div>
                  </SelectableGenomeArea>
                ) : (
                  ""
                )}
              </div>
              {scrollPanEnabled ? (
                <div
                  style={{
                    width: `${(scrollRunwayWindows * 2 + 1) * windowWidthRef.current + columnWidth}px`,
                    flexShrink: 0,
                    height: 1,
                    pointerEvents: "none",
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
        {configMenu ? (
          <ConfigMenuComponent
            key={configMenu.key}
            menuData={configMenu}
            darkTheme={darkTheme}
            parentBlockDimensions={trackWrapperRef.current?.getBoundingClientRect()}
            legendWidth={legendWidth}
          />
        ) : null}
      </OutsideClickDetector>
    </div>
  );
  /* How the pangenome view's "Zoom in here" moves the region (a
     zoomed-out bar's card, in linear view): a span of the reference's
     contig, turned into the genome's own bases and taken as the region the
     way the navigator takes one. Held still, so the view's shared state
     does not change with every render; the genome and onRegionSelected
     are read when it is called. */
  const onRegionSelectedRef = useRef(onRegionSelected);
  onRegionSelectedRef.current = onRegionSelected;
  const commitPangenomeRegion = useCallback(
    (start: number, end: number, contig?: string) => {
      const navContext = curGenomeConfig.current?.navContext;
      if (!navContext) return;
      if (!contig) {
        onRegionSelectedRef.current(start, end, "isJump");
        return;
      }
      const [bases] = navContext.convertGenomeIntervalToBases(
        new ChromosomeInterval(contig, start, end),
      );
      if (bases) onRegionSelectedRef.current(bases.start, bases.end, "isJump");
    },
    [],
  );
  return isPangenome ? (
    <PangenomeViewProvider
      windowWidth={windowWidthRef.current}
      onCommitRegion={commitPangenomeRegion}
      mode={pangenomeView}
      onModeChange={setPangenomeView}
      tubeGrouping={tubeGrouping}
      setTubeGrouping={setTubeGrouping}
      variantGrouping={variantGrouping}
      setVariantGrouping={setVariantGrouping}
    >
      {content}
    </PangenomeViewProvider>
  ) : (
    content
  );
});
export default memo(TrackManager);
