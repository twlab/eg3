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
import TrackLegend from "./commonComponents/TrackLegend";
import TrackHeader from "./commonComponents/TrackHeader";
import { pangenomeLegendColor } from "./PangenomeComponents/fetchPangenomeData";
import { pangenomeLegendOf } from "./PangenomeComponents/PangenomeTrackView";
import { useAllRows } from "./PangenomeComponents/Visualization/rowsShown";
import { GRAPH_PART } from "./PangenomeComponents/Visualization/VisualizationContainer";
import { PILL_WIDTH } from "./PangenomeComponents/Visualization/legendRows";
import { pastelColor } from "./PangenomeComponents/Visualization/pangenomeModel";

/** How tall the legend column's box for a track is (TrackLegend.tsx):
    nothing at a height of 0 or less; else the height, half of it beside a
    second axis, plus 2 except on a methylc track. Each row is as tall as
    its drawing or this, whichever is more, so the pangenome view, which
    has no column, keeps an empty box this tall and no track moves. */
function legendBoxHeight(props: {
  height?: number;
  trackModel?: any;
  axisScaleReverse?: any;
}): number {
  const height = props?.height;
  if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) {
    return 0;
  }
  const axisHeight = props.axisScaleReverse ? height * 0.5 : height;
  return axisHeight + (props.trackModel?.type === "methylc" ? 0 : 2);
}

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
  legendHeader = false,
  onConfigChange,
}) {
  /* The legend column's width on screen: the user's legendWidth, or none
     in the pangenome view, where the legend is a glass header over the
     track (TrackHeader.tsx, PLAN-remastered-2.md section 3). */
  const colWidth = columnWidth ?? legendWidth;
  /* The room a pangenome row's region has: its glass pill's in the
     pangenome view. Never the column's 0: the ?: fallbacks of legendWidth
     here and in the draws turn a 0 into 120. */
  const pillWidth = legendHeader
    ? PILL_WIDTH
    : legendWidth
      ? legendWidth
      : 120;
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
         left edge in the pangenome view. */
      beamOffset: legendHeader ? 0 : legendWidth ? legendWidth : 120,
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
            updatedLegend.current = { ...updatedLegend.current, rows: words.rows, note: words.note, rulers: words.rulers, more: words.more };
          }
          setLegend((prev) => (prev ? { ...prev, rows: words.rows, note: words.note, rulers: words.rulers, more: words.more } : prev));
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

  return (
    <div
      style={{
        display: "flex",
        position: "relative",
      }}
    >
      {legendHeader ? (
        /* The pangenome view: no column. The slot takes no width and holds
           the glass header over the track's top-left corner; it stays still
           on a pan as the column did. */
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
          {/* The column's box set each row's height: kept, empty, so no
              track moves. */}
          <div
            style={{
              width: 0,
              height:
                legendBoxHeight({ height: legendHeight, trackModel }) +
                (legend?.reverseStrandLegendProps
                  ? legendBoxHeight(legend.reverseStrandLegendProps)
                  : 0),
            }}
          />
          <TrackHeader
            trackModel={trackModel}
            legend={legend}
            height={legendHeight}
            label={trackModel.options?.label ?? legend?.label ?? ""}
            fontColor={trackModel.options?.legendFontColor}
            orbColor={
              /* A haplotype's dot is its bar's own colour (linearModel.ts). */
              pangenomePart !== null && pangenomePart !== GRAPH_PART
                ? pastelColor(pangenomePart)
                : pangenomeLegendColor(trackModel)
            }
            light={pangenomePart !== null}
            lane={pangenomePart !== null && pangenomePart !== GRAPH_PART}
            passThrough={pangenomePart === GRAPH_PART}
            chips={
              <>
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
                <HiddenIndicator
                  chip
                  numHidden={
                    viewComponent && viewComponent.numHidden
                      ? viewComponent.numHidden
                      : ""
                  }
                  color={trackModel.isSelected ? "black" : "var(--font-color)"}
                  height={0}
                  isVisible={
                    viewComponent && viewComponent.numHidden && !isLoading
                  }
                  legendWidth={legendWidth}
                />
              </>
            }
          />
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
          <div
            style={{
              width: legendWidth,
              display: "flex",
              flexDirection: "column",
              backgroundColor: trackModel.isSelected
                ? "yellow"
                : "var(--bg-color)",
              color: trackModel.options?.legendFontColor
                ? trackModel.options.legendFontColor
                : trackModel.isSelected
                  ? "black"
                  : /* The graph's rows: the reference blue, alt paths green. */
                    (pangenomeLegendColor(trackModel) ?? "var(--font-color)"),

              pointerEvents: "auto",
            }}
          >
            {/* <p
              className="TrackLegend-label"
              style={{
                position: "absolute",
                wordWrap: "break-word",
                whiteSpace: "normal",
                margin: 0,
                zIndex: 1,
              }}
            >
              {trackModel.options?.label ?? legend?.label ?? ""}
            </p> */}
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
              rows={legend?.rows}
            />
            {legend?.reverseStrandLegendProps && (
              <TrackLegend
                {...legend.reverseStrandLegendProps}
                legendWidth={legendWidth}
              />
            )}
          </div>
          {/* Show Loading component when loading, or HiddenIndicator when data is loaded and items are hidden */}
          <Loading
            buttonLabel={
              (viewComponent && dataIdx !== viewComponent.dataIdx) ||
              !viewComponent
                ? "Loading View"
                : "Getting Data"
            }
            height={
              !viewComponent
                ? 40
                : getConfigOptions().displayMode === "full"
                  ? !fetchError.current
                    ? svgHeight.current
                    : 40
                  : !fetchError.current
                    ? getConfigOptions().height
                    : 40
            }
            color={trackModel.isSelected ? "black" : "var(--font-color)"}
            isVisible={
              trackModel.id in messageData ||
              !viewComponent ||
              (viewComponent && dataIdx !== viewComponent.dataIdx)
            }
            legendWidth={legendWidth}
          >
            {loadingLoci}
          </Loading>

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
            isVisible={
              viewComponent &&
              viewComponent.numHidden &&
              !(
                trackModel.id in messageData ||
                !viewComponent ||
                (viewComponent && dataIdx !== viewComponent.dataIdx)
              )
            }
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
            <div style={{ position: "relative", overflow: "hidden" }}>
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
