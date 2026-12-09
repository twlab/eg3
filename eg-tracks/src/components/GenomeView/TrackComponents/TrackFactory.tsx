import React, { memo } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TrackProps } from "../../../models/trackModels/trackProps";
import ReactDOM from "react-dom";
import { getTrackXOffset } from "./CommonTrackStateChangeFunctions.tsx/getTrackPixelXOffset";

import ErrorBoundary from "./commonComponents/ErrorBoundary";

import {
  dynamicMatplotTracks,
  getDisplayModeFunction,
} from "./displayModeComponentMap";
const TOP_PADDING = 2;
import { trackOptionMap } from "./defaultOptionsMap";
import _ from "lodash";
import MetadataIndicator from "./commonComponents/MetadataIndicator";
import Loading from "./commonComponents/Loading";
import "./commonComponents/loading.css";
import { geneClickToolTipMap } from "./renderClickTooltipMap";
import HiddenIndicator from "./commonComponents/HiddenIndicator";
import { groupTracksArrMatPlot } from "./CommonTrackStateChangeFunctions.tsx/cacheFetchedData";
import VerticalDivider from "./commonComponents/VerticalDivider";
import TrackLegend, { legendCellHeight } from "./commonComponents/TrackLegend";
import TrackHeader from "./commonComponents/TrackHeader";
import LaneLegend from "./PangenomeComponents/Visualization/LaneLegend";
import LaneRegions from "./PangenomeComponents/Visualization/LaneRegions";
import { useLaneCounting } from "./PangenomeComponents/Visualization/laneCounting";
import LaneLabels from "./PangenomeComponents/Visualization/LaneLabels";
import { blockRing } from "./PangenomeComponents/Visualization/blockColor";
import { pangenomeLegendColor } from "./PangenomeComponents/fetchPangenomeData";
import { pangenomeLegendOf } from "./PangenomeComponents/PangenomeTrackView";
import { useAllRows } from "./PangenomeComponents/Visualization/rowsShown";
import { GRAPH_PART } from "./PangenomeComponents/Visualization/VisualizationContainer";
import TubeNames from "./PangenomeComponents/TubeNames";
import { PILL_WIDTH } from "./PangenomeComponents/Visualization/legendRows";
import { pastelColor } from "./PangenomeComponents/Visualization/pangenomeModel";

const TrackFactory: React.FC<TrackProps> = memo(function TrackFactory({
  basePerPixel,
  side,
  windowWidth = 0,
  genomeConfig,
  trackModel,
  dataIdx,
  signalTrackLoadComplete,
  id,
  setShow3dGene,
  isThereG3dTrack,
  viewWindowConfigChange,
  sentScreenshotData,
  newDrawData,

  trackManagerState,
  globalTrackState,
  isScreenShotOpen,
  legendRef,
  metaSets,
  onColorBoxClick,
  messageData,
  Toolbar,
  handleRetryFetchTrack,
  onBandDrawn,
  initialLoad,
  selectedRegionSet,
  legendWidth,
  columnWidth,
  pangenomeView = false,
  pangenomeGaps = false,
  /* The pangenome view with its legend inside the drawing: no column
     (TrackManager LEGEND_INSIDE; PLAN-legend-inside.md, in
     eg3/claude-memory). */
  legendInside = false,
  onConfigChange,
}) {
  /* The legend column's width on screen: the user's legendWidth, or none in
     the pangenome view with its legend inside the drawing (since
     2026-12-06; from 2026-12-02 to then it had the column too). */
  const colWidth = columnWidth ?? legendWidth;
  /* The width a pangenome row's region is split into lines for: wide
     enough for one line. The panel wraps the words itself (legendFit.ts). */
  const pillWidth = PILL_WIDTH;
  function getConfigOptions() {
    try {
      const globalCfg = trackManagerState.current.globalConfig;
      if (globalCfg) {
        const entry = globalCfg.current
          ? globalCfg.current[`${id}`]
          : globalCfg[`${id}`];
        if (entry && entry.configOptions) {
          return entry.configOptions;
        }
      }
    } catch (e) {}
    return trackOptionMap[trackModel.type]
      ? {
          ...trackOptionMap[`${trackModel.type}`].defaultOptions,
          ...(trackModel.options || {}),
        }
      : { ...trackOptionMap["error"].defaultOptions };
  }

  const scrollPanEnabled = true;
  const svgHeight = useRef(40);
  const updateSide = useRef("right");
  const updatedLegend = useRef<any>(undefined);
  /* The window on screen as the last draw or pan gave it. */
  const lastViewWindow = useRef<any>(undefined);
  const fetchError = useRef<string | null>(null);

  const caches = trackManagerState.current.caches;

  const xPos = useRef(0);
  const [legend, setLegend] = useState<any>(null);
  const [viewComponent, setViewComponent] = useState<{
    [key: string]: any;
  } | null>(null);

  const [toolTip, setToolTip] = useState<any>();
  const [toolTipVisible, setToolTipVisible] = useState(false);

  function getHeight(numRows: number): number {
    let rowHeight = trackOptionMap[`${trackModel.type}`].ROW_HEIGHT;
    let options = getConfigOptions();
    let rowsToDraw = Math.min(numRows, options.maxRows);
    if (options.hideMinimalItems) {
      rowsToDraw -= 1;
    }
    if (rowsToDraw < 1) {
      rowsToDraw = 1;
    }

    return trackModel.type === "modbed"
      ? (rowsToDraw + 1) * rowHeight + 2
      : rowsToDraw * rowHeight + TOP_PADDING;
  }
  // MARK: CREATESVG
  function createSVGOrCanvas(
    trackState,
    genesArr,
    curDataIdx,
    xvalues = null,
    placeFeature = null,
  ) {
    const curXPos = getTrackXOffset(trackState, windowWidth);

    const displayArgs: any = {
      basesByPixel: basePerPixel,
      genesArr,
      genomeConfig,
      genomeName: genomeConfig.genome.getName(),
      trackState,
      windowWidth,
      configOptions: getConfigOptions(),
      renderTooltip:
        trackModel.type === "modbed" ? renderTooltipModbed : renderTooltip,
      svgHeight,
      updatedLegend,
      trackModel,
      getGenePadding: trackOptionMap[`${trackModel.type}`]
        ? trackOptionMap[`${trackModel.type}`].getGenePadding
        : trackOptionMap["error"].getGenePadding,
      getHeight,
      ROW_HEIGHT: trackOptionMap[`${trackModel.type}`]
        ? trackOptionMap[`${trackModel.type}`].ROW_HEIGHT
        : trackOptionMap["error"].ROW_HEIGHT,
      groupScale: trackState.groupScale,
      xvaluesData: xvalues,
      onClose,
      errorInfo: fetchError.current,
      handleRetryFetchTrack: handleRetryFetchTrack,
      initialLoad: initialLoad.current,
      placeFeature,
      legendWidth: legendWidth ? legendWidth : 120,
      pillWidth,
      /* Where the data starts in the track block, which the heatmap's beams
         are placed from (HoverToolTip.tsx): after the column, or at the
         block's left with no column. */
      beamOffset: legendInside ? 0 : legendWidth ? legendWidth : 120,
    };

    // try {
    const res = getDisplayModeFunction(displayArgs);

    if (curDataIdx === dataIdx) {
      signalTrackLoadComplete(id);
      updateSide.current = side;
      let result;
      let numHidden = 0;

      if (
        typeof res === "object" &&
        Object.prototype.hasOwnProperty.call(res, "numHidden")
      ) {
        result = res.component;
        numHidden = res.numHidden;
      } else {
        result = res;
      }

      try {
        result = (
          <ErrorBoundary errorDrawData={displayArgs} fetchError={fetchError}>
            {result as any}
          </ErrorBoundary>
        );
      } catch (wrapErr) {
        console.error("Error wrapping result with ErrorBoundary:", wrapErr);
      }

      xPos.current = curXPos;

      // startTransition(() =>
      setViewComponent({
        component: result,
        dataIdx: curDataIdx,
        numHidden: numHidden,
        visData: trackState.visData,
        xPos: curXPos,
        viewWindow: trackState.viewWindow,
      });
      // ,
      // );
    }
  }
  function onClose() {
    setToolTipVisible(false);
    setToolTip(null);
  }
  // MARK: clickTool
  function renderTooltip(event, gene) {
    let currtooltip;
    try {
      const trackType =
        trackModel.type === "rmskv2" ? "repeatmasker" : trackModel.type;
      currtooltip = geneClickToolTipMap[`${trackType}`]({
        gene,
        feature: gene,
        snp: gene,
        vcf: gene,
        trackModel,
        pageX: event.pageX,
        pageY: event.pageY,
        name: genomeConfig.genome._name,
        onClose: onClose,
        isThereG3dTrack: isThereG3dTrack,
        setShow3dGene: setShow3dGene,
        configOptions: getConfigOptions(),
      });
    } catch (err) {
      currtooltip = (
        <div
          style={{
            position: "absolute",
            left: event.pageX,
            top: event.pageY,
            background: "#fff0f0",
            border: "1px solid red",
            padding: "8px",
            zIndex: 1001,
            borderRadius: 4,
          }}
        >
          <span style={{ color: "red" }}>Tooltip error: {String(err)}</span>
          <button style={{ marginLeft: 8 }} onClick={onClose}>
            ✕
          </button>
        </div>
      );
    }
    setToolTipVisible(true);
    setToolTip(ReactDOM.createPortal(currtooltip, document.body));
  }

  function renderTooltipModbed(
    event,
    feature,
    bs,
    type,
    onCount = "",
    onPct = "",
    total = "",
  ) {
    let currtooltip;
    try {
      if (type === "norm") {
        currtooltip = geneClickToolTipMap["normModbed"]({
          bs,
          pageX: event.pageX,
          pageY: event.pageY,
          feature,
          onClose,
        });
      } else {
        currtooltip = geneClickToolTipMap["barModbed"]({
          feature,
          pageX: event.pageX,
          pageY: event.pageY,
          onCount,
          onPct,
          total,
          onClose,
        });
      }
    } catch (err) {
      currtooltip = ReactDOM.createPortal(
        <div
          style={{
            position: "absolute",
            left: event.pageX,
            top: event.pageY,
            background: "#fff0f0",
            border: "1px solid red",
            padding: "8px",
            zIndex: 1001,
            borderRadius: 4,
          }}
        >
          <span style={{ color: "red" }}>Tooltip error: {String(err)}</span>
          <button style={{ marginLeft: 8 }} onClick={onClose}>
            ✕
          </button>
        </div>,
        document.body,
      );
    }
    setToolTipVisible(true);
    setToolTip(currtooltip);
  }

  useEffect(() => {
    if (viewComponent && viewComponent.dataIdx === dataIdx) {
      setLegend(updatedLegend.current);
    }
  }, [viewComponent]);
  /* The band on screen, newly drawn: told before the browser paints it, so
     the scroll moves with the picture. */
  useLayoutEffect(() => {
    if (viewComponent && viewComponent.dataIdx === dataIdx) {
      onBandDrawn?.(viewComponent.dataIdx);
    }
  }, [viewComponent]);
  // MARK:[newDrawDat
  // Helper function to handle track drawing logic for newDrawData, viewWindowConfigChange, and configChange
  function handleTrackDraw({
    cacheTrackData,
    trackState,
    viewWindow,
    groupScale,
    xvalues,
    curDataIdx,
    placeFeature,
  }) {
    const primaryVisData = trackState.genomicFetchCoord
      ? trackState.genomicFetchCoord[trackState.primaryGenName].primaryVisData
      : trackState.visData;
    if (cacheTrackData.trackType !== "genomealign") {
      let visRegion =
        !cacheTrackData.usePrimaryNav &&
        trackState.genomicFetchCoord[cacheTrackData.queryGenome]?.queryRegion
          ? trackState.genomicFetchCoord[cacheTrackData.queryGenome].queryRegion
          : primaryVisData.visRegion;
      trackState["visRegion"] = visRegion;
    }
    trackState["visWidth"] = primaryVisData.visWidth
      ? primaryVisData.visWidth
      : windowWidth * 3;
    trackState["dataIdx"] = curDataIdx;

    fetchError.current = cacheTrackData["error"]
      ? cacheTrackData["error"]
      : null;

    if (cacheTrackData["error"]) {
      createSVGOrCanvas(
        trackState,
        fetchError.current,
        curDataIdx,
        xvalues ? xvalues : null,
      );
    } else if (
      !cacheTrackData.useExpandedLoci &&
      cacheTrackData.usePrimaryNav
    ) {
      let combinedData: Array<any> = [];
      let currIdx = curDataIdx + 1;
      let noData = false;

      if (dynamicMatplotTracks.has(trackModel.type)) {
        // matplot/dynamic use precomputed xvalues when available. dynamicbed is
        // arranged in GroupedTrackManager (placeFeature), but we still always
        // hand it the raw per-sub-track data as a fallback so it never renders
        // empty on a draw where placeFeature isn't cached yet — its component
        // prefers placeFeature and only arranges this data when it's absent.
        // Gather the 3 stitched regions and bucket them by sub-track. This runs
        // before the placeFeature/xvalues short-circuit below.
        if (
          trackModel.type !== "dynamicbed" &&
          cacheTrackData[`${curDataIdx}`]?.["xvalues"]
        ) {
          combinedData = [];
        } else {
          for (let i = 0; i < 3; i++) {
            if (cacheTrackData[currIdx]?.dataCache) {
              combinedData.push(cacheTrackData[currIdx]);
            }
            currIdx--;
          }
          combinedData = groupTracksArrMatPlot(combinedData);
        }
      } else if (
        cacheTrackData[`${curDataIdx}`]?.["xvalues"] ||
        cacheTrackData[`${curDataIdx}`]?.["placeFeature"]
      ) {
        combinedData = [];
      } else {
        for (let i = 0; i < 3; i++) {
          if (!cacheTrackData[currIdx] || !cacheTrackData[currIdx].dataCache) {
            noData = true;
            continue;
          }
          combinedData.push(cacheTrackData[currIdx]);
          currIdx--;
        }
      }
      if (!noData) {
        if (viewWindow) {
          trackState["viewWindow"] = viewWindow;
        }
        if (groupScale !== undefined) {
          trackState["groupScale"] = groupScale;
        }
        createSVGOrCanvas(
          trackState,
          combinedData,
          curDataIdx,
          xvalues ? xvalues : null,
          placeFeature ? placeFeature : null,
        );
      }
    } else {
      const combinedData = cacheTrackData[curDataIdx]
        ? cacheTrackData[curDataIdx].dataCache
        : null;
      if (viewWindow) {
        trackState["viewWindow"] = viewWindow;
      }

      if (combinedData) {
        createSVGOrCanvas(
          trackState,
          combinedData,
          curDataIdx,
          xvalues ? xvalues : null,
          placeFeature ? placeFeature : null,
        );
      }
    }
  }

  useEffect(() => {
    if (
      newDrawData.completedFetchedRegion &&
      newDrawData.completedFetchedRegion.current["done"][id] === false
    ) {
      if (dataIdx === newDrawData.completedFetchedRegion.current["key"]) {
        newDrawData.completedFetchedRegion.current["done"][id] = true;
      } else {
        return;
      }
      if (dataIdx !== newDrawData.curDataIdx) {
        return;
      }
      if (
        !caches[`${id}`] ||
        !globalTrackState.current?.trackStates?.[dataIdx] ||
        !globalTrackState.current?.trackStates?.[dataIdx]?.trackState
          ?.genomicFetchCoord
      ) {
        return;
      }

      const cacheTrackData = caches[`${id}`];
      let trackState = {
        ...globalTrackState.current.trackStates[dataIdx].trackState,
      };

      lastViewWindow.current = newDrawData.viewWindow;
      handleTrackDraw({
        cacheTrackData,
        trackState,
        viewWindow: newDrawData.viewWindow,
        groupScale:
          globalTrackState.current.trackStates[dataIdx].trackState[
            "groupScale"
          ],
        xvalues: cacheTrackData[dataIdx]?.xvalues,
        placeFeature: cacheTrackData[dataIdx]?.placeFeature,
        curDataIdx: newDrawData.curDataIdx,
      });
    }
  }, [newDrawData]);

  // MARK: [viewWindowConfigChange]

  useEffect(() => {
    if (viewWindowConfigChange && id in viewWindowConfigChange.trackToDrawId) {
      if (viewWindowConfigChange.curDataIdx !== dataIdx) {
        return;
      }
      if (!globalTrackState.current?.trackStates?.[dataIdx]?.trackState) {
        return;
      }

      let trackState = _.cloneDeep(
        globalTrackState.current.trackStates[dataIdx].trackState,
      );
      let cacheTrackData = caches[`${id}`];
      const xDiff =
        viewWindowConfigChange.viewWindow.start -
        trackState?.visData?.viewWindow.start;
      const sameRegionViewWindow = {
        start:
          trackState?.genomicFetchCoord[trackState.primaryGenName]
            ?.primaryVisData?.viewWindow?.start + xDiff,
        end:
          trackState?.genomicFetchCoord[trackState.primaryGenName]
            ?.primaryVisData?.viewWindow?.end + xDiff,
      };

      /* A pangenome haplotype's band is drawn once and translated on a
         pan; only its legend follows the window (PLAN-legend.md). */
      if (trackModel.type === "pangenome") {
        const band = cacheTrackData?.[dataIdx]?.dataCache;
        const primary =
          trackState?.genomicFetchCoord?.[trackState.primaryGenName]
            ?.primaryVisData;
        if (band && primary && (primary.pangenomeView ?? "linear") === "linear") {
          lastViewWindow.current = sameRegionViewWindow;
          const words = pangenomeLegendOf(
            band,
            trackModel.options?.part ?? GRAPH_PART,
            primary,
            sameRegionViewWindow,
            pillWidth,
          );
          if (updatedLegend.current) {
            updatedLegend.current = { ...updatedLegend.current, rows: words.rows, note: words.note, rulers: words.rulers, more: words.more, pair: words.pair };
          }
          setLegend((prev) => (prev ? { ...prev, rows: words.rows, note: words.note, rulers: words.rulers, more: words.more, pair: words.pair } : prev));
        }
        return;
      }

      handleTrackDraw({
        cacheTrackData,
        trackState,
        viewWindow: sameRegionViewWindow,
        groupScale:
          globalTrackState.current.trackStates[dataIdx].trackState[
            "groupScale"
          ],
        xvalues: cacheTrackData[dataIdx]?.xvalues,
        placeFeature: cacheTrackData[dataIdx]?.placeFeature,
        curDataIdx: viewWindowConfigChange.curDataIdx,
      });
    }
  }, [viewWindowConfigChange]);

  /* A pangenome haplotype's legend can show every one of its rows, or the
     default rows again (rowsShown.ts, PLAN-copies-simple.md): the lane's
     height and its legend change, so the band on screen is drawn again
     from what is cached, for the window the legend was last told. */
  const allRows = useAllRows(
    trackModel.type === "pangenome" ? (trackModel.options?.part ?? null) : null,
  );
  const drawnAllRows = useRef(allRows);
  useEffect(() => {
    if (drawnAllRows.current === allRows) return;
    drawnAllRows.current = allRows;
    const cacheTrackData = caches[`${id}`];
    const held = globalTrackState.current?.trackStates?.[dataIdx]?.trackState;
    if (!cacheTrackData || !held?.genomicFetchCoord) return;
    handleTrackDraw({
      cacheTrackData,
      trackState: { ...held },
      viewWindow: lastViewWindow.current,
      groupScale: held["groupScale"],
      xvalues: cacheTrackData[dataIdx]?.xvalues,
      placeFeature: cacheTrackData[dataIdx]?.placeFeature,
      curDataIdx: dataIdx,
    });
  }, [allRows]);

  // MARK: Screenshot
  useEffect(() => {
    if (isScreenShotOpen) {
      async function handle() {
        if (!viewComponent) {
          return;
        }
        let cacheDataIdx = dataIdx;

        let cacheTrackData = caches[`${id}`];
        let combinedData: any = [];
        let trackState = _.cloneDeep(
          globalTrackState.current.trackStates[cacheDataIdx].trackState,
        );
        if (cacheTrackData["error"]) {
          sentScreenshotData({
            isError: fetchError.current,
            trackId: id,
          });
          return;
        } else if (
          !cacheTrackData.useExpandedLoci &&
          cacheTrackData.usePrimaryNav
        ) {
          let currIdx = dataIdx + 1;
          var noData = false;
          for (let i = 0; i < 3; i++) {
            if (
              !cacheTrackData[currIdx] ||
              !cacheTrackData[currIdx].dataCache
            ) {
              noData = true;
              continue;
            }

            combinedData.push(_.clone(cacheTrackData[currIdx]));

            currIdx--;
          }

          if (!noData) {
            trackState["groupScale"] =
              globalTrackState.current.trackStates[dataIdx].trackState[
                "groupScale"
              ];
          }
        } else {
          combinedData = cacheTrackData[dataIdx]
            ? _.clone(cacheTrackData[dataIdx].dataCache)
            : null;
        }

        const primaryVisData =
          trackState.genomicFetchCoord[trackState.primaryGenName]
            .primaryVisData;
        let visRegion = !cacheTrackData.usePrimaryNav
          ? trackState.genomicFetchCoord[caches[`${id}`].queryGenome]
              .queryRegion
          : primaryVisData.visRegion;
        // need to create visRegion to use for draw because trackState doesn't globaltrackState don't keep it
        trackState["visRegion"] = visRegion;
        trackState["viewWindow"] = viewComponent.viewWindow;
        let drawOptions = { ...getConfigOptions() };
        drawOptions["forceSvg"] = true;
        trackState["groupScale"] =
          globalTrackState.current.trackStates[dataIdx].trackState[
            "groupScale"
          ];

        if (combinedData) {
          sentScreenshotData({
            genomeName: genomeConfig.genome.getName(),
            genesArr: combinedData,
            trackState,
            windowWidth,
            configOptions: drawOptions,
            svgHeight: svgHeight.current
              ? svgHeight.current
              : getConfigOptions().height,
            trackModel,
            basesByPixel: basePerPixel,
            genomeConfig,
            xvaluesData: cacheTrackData[dataIdx].xvalues
              ? cacheTrackData[dataIdx].xvalues
              : null,
            isError: fetchError.current,
            trackId: id,
            legendWidth: legendWidth ? legendWidth : 120,

            placeFeature: cacheTrackData[dataIdx]?.placeFeature,
            visData: viewComponent.visData,
          });
        }
      }

      handle();
    }
  }, [isScreenShotOpen]);

  // MARK: RENDER

  /* The legend's height, as the column's TrackLegend is given it. */
  const legendHeight =
    legend?.height ??
    (fetchError.current
      ? 40
      : getConfigOptions().displayMode === "full" ||
          getConfigOptions().displayMode === "detail" ||
          (svgHeight.current && getConfigOptions().displayMode === "auto")
        ? svgHeight.current
        : getConfigOptions().height);
  const isLoading =
    trackModel.id in messageData ||
    !viewComponent ||
    (viewComponent && dataIdx !== viewComponent.dataIdx);
  const loadingLabel =
    (viewComponent && dataIdx !== viewComponent.dataIdx) || !viewComponent
      ? "Loading View"
      : "Getting Data";
  /* The loci being fetched, which the loading button lists on a click. */
  const loadingLoci = (
    <div>
      {trackModel.id in messageData
        ? messageData[`${trackModel.id}`].map((item, index) => {
            return (
              <div key={`${trackModel.index}loading-` + `${index}`}>
                {item.genomicLoci
                  ? item.genomicLoci.map((item) => item.toString())
                  : ""}{" "}
              </div>
            );
          })
        : ""}
    </div>
  );
  const metadataBoxes = (
    <div
      style={{
        position: "absolute",
        top: 0,
        zIndex: 3,
        pointerEvents: "auto",
        height: fetchError.current
          ? 40
          : getConfigOptions().displayMode === "full"
            ? svgHeight.current
            : !getConfigOptions().isCombineStrands &&
                trackModel.type === "methylc"
              ? getConfigOptions().height * 2
              : getConfigOptions().height,
        left:
          windowWidth + (colWidth - (15 * metaSets.terms.length - 1)), // add the column's width to push element to correct position but need to subtract 15 and * number of terms because width of colorbox
      }}
    >
      <MetadataIndicator
        track={trackModel}
        terms={metaSets.terms}
        onClick={onColorBoxClick}
        height={
          fetchError.current
            ? 40
            : svgHeight.current
              ? svgHeight.current
              : !getConfigOptions().isCombineStrands &&
                  trackModel.type === "methylc"
                ? getConfigOptions().height * 2
                : getConfigOptions().height
        }
      />
    </div>
  );
  /* Which of the pangenome's own tracks this is: the graph's row, a
     haplotype's lane, or neither. */
  const pangenomePart =
    trackModel.type === "pangenome"
      ? (trackModel.options?.part ?? GRAPH_PART)
      : null;
  /* A haplotype's lane: its legend is a panel a row (LaneLegend.tsx). */
  const lanePart =
    pangenomePart !== null && pangenomePart !== GRAPH_PART
      ? pangenomePart
      : null;
  /* In the pangenome view, the haplotype a track of another kind belongs
     to (its methylation, say): its legend is glass in that haplotype's
     bar's colour, with its orb, as the haplotype's own is. */
  const primaryName = genomeConfig?.genome?.getName?.();
  const ownerName = caches?.[`${id}`]?.queryGenome;
  const hapOfTrack =
    pangenomeView &&
    pangenomePart === null &&
    trackModel.type !== "ruler" &&
    ownerName &&
    ownerName !== primaryName
      ? ownerName
      : null;
  const hapColor = hapOfTrack ? pastelColor(hapOfTrack) : undefined;
  const columnWide = legendWidth ? legendWidth : 120;

  /* The loading chip: a small one with its spinner, as the legend inside
     the drawing had it; with the column, just right of the column at the
     track's top, after a haplotype's region (the user, 2026-12-08: "I like
     how the loading looks when we have the previous non 120 width design
     ... make it come after the view region like the last design else just
     to the top right of the legend in eg"). */
  const loadingChip = (
    <Loading
      chip
      buttonLabel={loadingLabel}
      height={0}
      color={trackModel.isSelected ? "black" : "var(--font-color)"}
      isVisible={isLoading}
      legendWidth={legendWidth}
    >
      {loadingLoci}
    </Loading>
  );
  /* While a haplotype's sites are counted, once it has loaded: a chip in
     the loading chip's place, "counting sites" (laneCounting.ts; the user,
     2026-12-08: "just after loading view change text to counting sites
     instead and remove the counting sites draw"). */
  const counting = useLaneCounting(lanePart);
  const countingChip =
    counting && !isLoading ? (
      <span
        className="TrackHeader-glass TrackHeader-chip TrackHeader-counting"
        title="The sites of this view are being counted: the multiallelic and nested marks come when they are."
      >
        <span className="TrackHeader-spinner" aria-hidden="true" />
        counting sites
      </span>
    ) : null;
  /* The loading and hidden chips after a label inside the drawing. */
  const insideChips = (
    <>
      {loadingChip}
      <HiddenIndicator
        chip
        numHidden={
          viewComponent && viewComponent.numHidden ? viewComponent.numHidden : ""
        }
        color={trackModel.isSelected ? "black" : "var(--font-color)"}
        height={0}
        isVisible={viewComponent && viewComponent.numHidden && !isLoading}
        legendWidth={legendWidth}
      />
    </>
  );

  return (
    <div
      style={{
        display: "flex",
        position: "relative",
      }}
    >
      {legendInside ? (
        /* The pangenome view with its legend inside the drawing: no column.
           The slot takes no width and holds the labels over the track's
           left; it stays still on a pan as the column did. A haplotype's
           labels are on its bars (LaneLabels.tsx), every other track's name
           over its top-left corner (TrackHeader.tsx). */
        <div
          ref={legendRef}
          style={
            scrollPanEnabled
              ? {
                  position: "sticky",
                  left: 0,
                  alignSelf: "stretch",
                  flexShrink: 0,
                  width: 0,
                  willChange: "transform",
                  zIndex: 2,
                  pointerEvents: "none",
                }
              : {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: 0,
                  willChange: "transform",
                  zIndex: 2,
                  pointerEvents: "none",
                }
          }
        >
          {/* The column's cell set each track's height: kept, empty, so no
              track moves. The pangenome's own tracks (the reference's row
              and each haplotype's) take their drawing's height and no
              more: no 2 px under them (the user, 2026-12-06: "remove the
              slight bottom padding below each track"). */}
          <div
            style={{
              width: 0,
              height:
                pangenomePart !== null
                  ? legendHeight > 0
                    ? legendHeight
                    : 0
                  : legendCellHeight({
                      height: legendHeight,
                      trackModel,
                      reverseStrandLegendProps:
                        legend?.reverseStrandLegendProps?.axisScale &&
                        legend.reverseStrandLegendProps.height > 0
                          ? legend.reverseStrandLegendProps
                          : undefined,
                    }),
            }}
          />
          {lanePart !== null ? (
            <LaneLabels
              name={lanePart}
              height={legendHeight}
              color={pastelColor(lanePart)}
              legend={legend}
              selected={trackModel.isSelected}
              fontColor={trackModel.options?.legendFontColor}
              chips={insideChips}
            />
          ) : (
            <TrackHeader
              trackModel={trackModel}
              legend={legend}
              height={legendHeight}
              label={trackModel.options?.label ?? legend?.label ?? ""}
              fontColor={trackModel.options?.legendFontColor}
              /* A haplotype's own track: glass in its bar's colour with its
                 orb; CHM13's own row: the reference's blue orb and name. */
              tone={hapColor}
              ring={hapColor ? blockRing(hapColor) : undefined}
              /* No orb on a haplotype's own track, its glass says whose it
                 is (the user, 2026-12-08: "The tracks that follows the track
                 don't need the bullet"); CHM13's own row has the
                 reference's. */
              orb={
                pangenomePart === GRAPH_PART
                  ? pangenomeLegendColor(trackModel)
                  : undefined
              }
              ink={
                pangenomePart === GRAPH_PART
                  ? pangenomeLegendColor(trackModel)
                  : undefined
              }
              over={
                pangenomeGaps && trackModel.type === "ruler"
                  ? String(primaryName ?? "").split(" · ")[0] || undefined
                  : undefined
              }
              light={pangenomePart !== null}
              passThrough={pangenomePart === GRAPH_PART}
              /* The graph's row in the tube view: each haplotype's name
                 after "CHM13" (TubeNames.tsx). */
              chips={
                pangenomePart === GRAPH_PART ? (
                  <>
                    <TubeNames />
                    {insideChips}
                  </>
                ) : (
                  insideChips
                )
              }
            />
          )}
          {metadataBoxes}
        </div>
      ) : (
      <div
        ref={legendRef}
        style={
          scrollPanEnabled
            ? {
                position: "sticky",
                left: 0,
                alignSelf: "stretch",
                flexShrink: 0,
                willChange: "transform",
                zIndex: 2,
                pointerEvents: "none",
              }
            : {
                position: "absolute",
                left: 0,
                top: 0,

                willChange: "transform",
                zIndex: 2,
                pointerEvents: "none",
              }
        }
      >
        {lanePart !== null ? (
          /* A haplotype's lane: a panel a row, and its rulers over the
             data. This element's parent's parent is the track, as the test
             tools find it. */
          <LaneLegend
            name={lanePart}
            width={columnWide}
            height={legendHeight}
            color={pastelColor(lanePart)}
            legend={legend}
            selected={trackModel.isSelected}
            fontColor={trackModel.options?.legendFontColor}
            /* No room under a pangenome track (the user, 2026-12-06:
               "remove the slight bottom padding below each track"). */
            flush
          />
        ) : (
          <div
            style={{
              width: legendWidth,
              display: "flex",
              flexDirection: "column",
              backgroundColor: "var(--bg-color)",
              pointerEvents: "auto",
            }}
          >
            <TrackLegend
              trackModel={trackModel}
              height={legendHeight}
              axisScale={legend?.axisScale}
              axisLegend={legend?.axisLegend}
              label={trackModel.options?.label ?? legend?.label ?? ""}
              forceSvg={legend?.forceSvg}
              trackViewRegion={legend?.trackViewRegion}
              selectedRegion={legend?.selectedRegion}
              trackWidth={legend?.trackWidth}
              noShiftFirstAxisLabel={legend?.noShiftFirstAxisLabel}
              legendWidth={legendWidth}
              note={legend?.note}
              /* The pangenome view with the gaps shown: no reference bar
                 is drawn for all rows, so the ruler's panel names the
                 reference over the contig. */
              over={
                /* The pangenome's name is "CHM13 · <its file>" (the
                   picker): the reference's sample is the first of it. */
                pangenomeGaps && trackModel.type === "ruler"
                  ? String(primaryName ?? "").split(" · ")[0] || undefined
                  : undefined
              }
              reverseStrandLegendProps={legend?.reverseStrandLegendProps}
              /* The pangenome view: a haplotype's track is glass in the
                 haplotype's colour with its orb; the graph's own row has
                 the reference's blue orb and name. */
              tone={hapColor}
              ring={hapColor ? blockRing(hapColor) : undefined}
              /* No orb on a haplotype's own track, its glass says whose it
                 is (the user, 2026-12-08: "The tracks that follows the track
                 don't need the bullet"); CHM13's own row has the
                 reference's. */
              orb={
                pangenomePart === GRAPH_PART
                  ? pangenomeLegendColor(trackModel)
                  : undefined
              }
              ink={
                pangenomePart === GRAPH_PART
                  ? pangenomeLegendColor(trackModel)
                  : undefined
              }
              /* The pangenome's own tracks: no room under them, as a lane. */
              flush={pangenomePart !== null}
            />
          </div>
        )}
        {lanePart !== null ? (
          /* A haplotype's region on screen, a label a row just right of the
             column, and the loading chip after the first (LaneRegions.tsx). */
          <LaneRegions
            name={lanePart}
            rows={legend?.rows ?? []}
            more={legend?.more}
            color={pastelColor(lanePart)}
            left={columnWide + 4}
            selected={trackModel.isSelected}
            fontColor={trackModel.options?.legendFontColor}
            chip={
              <>
                {loadingChip}
                {countingChip}
              </>
            }
          />
        ) : (
          /* A line just right of the column at the track's top: the tube
             map's names (TubeNames.tsx, nothing in the other views), as
             they were after "CHM13" with the legend inside, and the loading
             chip after them. Solid; on the pangenome's own tracks light in
             both themes. */
          <div
            className={`TrackHeader${pangenomePart !== null ? " TrackHeader-light" : ""} LegendTopLine`}
            style={{ left: columnWide + 4 }}
          >
            {pangenomePart === GRAPH_PART ? <TubeNames /> : null}
            {loadingChip}
          </div>
        )}
        {/* HiddenIndicator when data is loaded and items are hidden (the
            loading chip is beside the column since 2026-12-08). */}

        <HiddenIndicator
          numHidden={
            viewComponent && viewComponent.numHidden
              ? viewComponent.numHidden
              : ""
          }
          color={trackModel.isSelected ? "black" : "var(--font-color)"}
          height={
            getConfigOptions().displayMode === "full"
              ? !fetchError.current
                ? svgHeight.current
                : 40
              : !fetchError.current
                ? getConfigOptions().height
                : 40
          }
          xOffset={
            windowWidth / 2 + colWidth - (15 * metaSets.terms.length - 1)
          }
          isVisible={viewComponent && viewComponent.numHidden && !isLoading}
          legendWidth={legendWidth}
        />

        {metadataBoxes}
      </div>
      )}

      <div
        style={{
          display: "flex",
          height: fetchError.current
            ? 40
            : getConfigOptions().displayMode === "full" ||
                getConfigOptions().displayMode === "detail" ||
                (svgHeight.current && getConfigOptions().displayMode === "auto")
              ? svgHeight.current
              : !getConfigOptions().isCombineStrands &&
                  trackModel.type === "methylc"
                ? getConfigOptions().height * 2
                : getConfigOptions().height,

          position: "relative",
          willChange: "transform",
          left: scrollPanEnabled ? 0 : legendWidth,
          //  + viewComponent?.xOffset || 0,
        }}
      >
        <div
          style={{
            position: "absolute",
            lineHeight: 0,

            transform: `translateX(${viewComponent ? viewComponent.xPos : 0}px)`,
            backgroundColor: getConfigOptions().backgroundColor,
          }}
        >
          {Toolbar.skeleton && !viewComponent ? (
            <div style={{}}>
              <Toolbar.skeleton width={windowWidth} height={40} />
            </div>
          ) : (
            ""
          )}
          {viewComponent ? (
            <div
              style={{
                position: "relative",
                /* A pangenome track's own shell clips what it must
                   (VisualizationContainer.tsx): in linear view an outline
                   reaches past the drawing into the track below
                   (AeroOutline.tsx). */
                overflow: trackModel.type === "pangenome" ? "visible" : "hidden",
              }}
            >
              {viewComponent.component}
              {selectedRegionSet ? (
                <VerticalDivider visData={viewComponent.visData} />
              ) : (
                ""
              )}
            </div>
          ) : (
            ""
          )}
        </div>

        <div className={toolTipVisible ? "visible" : "hidden"}>{toolTip}</div>
      </div>
    </div>
  );
});

export default memo(TrackFactory);
