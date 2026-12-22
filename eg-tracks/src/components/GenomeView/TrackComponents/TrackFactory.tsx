import { dynamicTypes } from "../../../lib/browserFeatures";
import TrackModel from "../../../models/TrackModel";
import { InteractionGenome } from "../../../lib/InteractionViews";
import React, { memo } from "react";
import { useEffect, useRef, useState } from "react";
import { TrackProps } from "../../../models/trackModels/trackProps";
import ReactDOM from "react-dom";
import { getTrackXOffset } from "./CommonTrackStateChangeFunctions.tsx/getTrackPixelXOffset";

import ErrorBoundary from "./commonComponents/ErrorBoundary";

import {
  dynamicMatplotTracks,
  interactionTracks,
  getDisplayModeFunction,
} from "./displayModeComponentMap";
const TOP_PADDING = 2;
import { trackOptionMap } from "./defaultOptionsMap";
import MetadataIndicator from "./commonComponents/MetadataIndicator";
import Loading from "./commonComponents/Loading";
import "./commonComponents/loading.css";
import { createClickTooltipMap, geneClickToolTipMap as defaultTooltips } from "./renderClickTooltipMap";
import { LocalFileRecoveryContext, isDisconnectedTrack } from "../../../lib/LocalFileRecoveryContext";
import { PagePortalContext } from "../../../lib/PortalContext";
import { groupTracksArrMatPlot } from "./CommonTrackStateChangeFunctions.tsx/cacheFetchedData";
import VerticalDivider from "./commonComponents/VerticalDivider";
import TrackLegend from "./commonComponents/TrackLegend";

const RECOVERY_HEIGHT = 44;

const TrackFactory = memo(function TrackFactory({
  recovery,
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
  metaSets,
  onColorBoxClick,
  messageData,
  Toolbar,
  handleRetryFetchTrack,
  initialLoad,
  selectedRegionSet,
  legendWidth,
}: TrackProps & { recovery?: React.ReactNode }) {
  const pagePortal = React.useContext(PagePortalContext);
  // The cached SVG retains the click handler from its last draw. A 3D
  // panel can open or close beside a microscopy pane without a redraw.
  const showGene = useRef(isThereG3dTrack ? setShow3dGene : undefined);
  React.useLayoutEffect(() => {
    showGene.current = isThereG3dTrack ? setShow3dGene : undefined;
  }, [isThereG3dTrack, setShow3dGene]);
  const geneClickToolTipMap = React.useMemo(
    () => pagePortal ? createClickTooltipMap(pagePortal) : defaultTooltips,
    [pagePortal],
  );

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

  const svgHeight = useRef(40);
  const metadataRef = useRef<HTMLDivElement>(null);
  const updateSide = useRef("right");
  const updatedLegend = useRef<any>(undefined);
  const fetchError = useRef<string | null>(null);

  const caches = trackManagerState.current.caches;

  const xPos = useRef(0);
  const [legend, setLegend] = useState<any>(null);
  const [renderedView, setViewComponent] = useState<{
    [key: string]: any;
  } | null>(null);
  // A retry resets the plot and its error boundary. Keep the sticky legend
  // mounted so its scroll offset, height, and right-click target stay intact.
  const generation = caches[id]?.generation;
  const viewComponent = renderedView?.generation === generation ? renderedView : null;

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

    cacheDataIdx,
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
    };

    // try {
    const res = getDisplayModeFunction(displayArgs);

    if (cacheDataIdx === dataIdx) {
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
          <ErrorBoundary key={generation} errorDrawData={displayArgs} fetchError={fetchError}>
            {result as any}
          </ErrorBoundary>
        );
      } catch (wrapErr) {
        console.error("Error wrapping result with ErrorBoundary:", wrapErr);
      }

      xPos.current = curXPos;

      // startTransition(() =>
      setViewComponent({
        generation,
        component: result,
        // Keep references to this draw's inputs. The live cache may be
        // prefetched, evicted or replaced before a screenshot is requested.
        drawInputs: { trackState, genesArr, xvaluesData: xvalues, placeFeature },
        dataIdx: cacheDataIdx,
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
      currtooltip = geneClickToolTipMap[trackModel.type]({
        gene,
        dark: event.currentTarget?.closest?.("[data-theme]")?.getAttribute("data-theme") === "dark",
        feature: gene,
        snp: gene,
        vcf: gene,
        trackModel,
        pageX: event.pageX,
        pageY: event.pageY,
        name: genomeConfig.genome._name,
        onClose: onClose,
        setShow3dGene: showGene.current,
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
    setToolTip(ReactDOM.createPortal(currtooltip, pagePortal ?? document.body));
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
      const key = type === "bar" ? "barModbed" : "normModbed";
      currtooltip = geneClickToolTipMap[key]({
        feature,
        bs: type === "norm" ? bs : undefined,
        onCount,
        onPct,
        total,
        trackModel,
        dark: event.currentTarget?.closest?.("[data-theme]")?.getAttribute("data-theme") === "dark",
        pageX: event.pageX,
        pageY: event.pageY,
        onClose,
      });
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
        pagePortal ?? document.body,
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
  // MARK:[newDrawDat
  // Helper function to handle track drawing logic for newDrawData, viewWindowConfigChange, and configChange
  function handleTrackDraw({
    cacheTrackData,
    trackState,
    viewWindow,
    groupScale,
    xvalues,
    isInit,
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
    trackState["dataIdx"] = dataIdx;

    fetchError.current = cacheTrackData["error"]
      ? cacheTrackData["error"]
      : null;

    if (cacheTrackData["error"]) {
      createSVGOrCanvas(
        trackState,
        fetchError.current,
        dataIdx,
        xvalues ? xvalues : null,
      );
    } else if (
      !cacheTrackData.useExpandedLoci &&
      cacheTrackData.usePrimaryNav
    ) {
      let combinedData: Array<any> = [];
      let currIdx = dataIdx + 1;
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
          cacheTrackData[`${dataIdx}`]?.["xvalues"]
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
        cacheTrackData[`${dataIdx}`]?.["xvalues"] ||
        cacheTrackData[`${dataIdx}`]?.["placeFeature"]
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
          dataIdx,
          xvalues ? xvalues : null,
          placeFeature ? placeFeature : null,
        );
      }
    } else {
      const combinedData = cacheTrackData[dataIdx]
        ? cacheTrackData[dataIdx].dataCache
        : null;
      if (viewWindow) {
        trackState["viewWindow"] = viewWindow;
      }

      if (combinedData) {
        createSVGOrCanvas(
          trackState,
          combinedData,
          dataIdx,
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

      if (
        !caches[`${id}`] ||
        !globalTrackState.current.trackStates[dataIdx] ||
        !globalTrackState.current.trackStates[dataIdx].trackState
          .genomicFetchCoord
      ) {
        return;
      }

      const cacheTrackData = caches[`${id}`];
      let trackState = {
        ...globalTrackState.current.trackStates[dataIdx].trackState,
      };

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
        isInit: true,
      });
    }
  }, [newDrawData]);

  // MARK: [viewWindowConfigChange]

  useEffect(() => {
    if (viewWindowConfigChange && id in viewWindowConfigChange.trackToDrawId) {
      // As for the initial draw, only top-level window fields are changed.
      const trackState = { ...globalTrackState.current.trackStates[dataIdx].trackState };
      let cacheTrackData = caches[`${id}`];
      handleTrackDraw({
        cacheTrackData,
        trackState,
        viewWindow: viewWindowConfigChange.viewWindow,
        groupScale:
          globalTrackState.current.trackStates[dataIdx].trackState[
            "groupScale"
          ],
        xvalues: cacheTrackData[dataIdx]?.xvalues,
        placeFeature: cacheTrackData[dataIdx]?.placeFeature,
        isInit: false,
      });
    }
  }, [viewWindowConfigChange]);

  // Missing files can be detected before fetching. Don't wait for the reader
  // (or a zoom threshold) to unblock the other tracks and navigation tools.
  const recovering = recovery != null;
  useEffect(() => {
    if (recovering) signalTrackLoadComplete(id);
  }, [recovering, id, generation, signalTrackLoadComplete]);

  const isLoading = !recovering &&
    (trackModel.id in messageData || !viewComponent || dataIdx !== viewComponent.dataIdx);

  // Report the committed row before the manager collects the snapshot in
  // its passive effect. A pending row stays skipped until the next retake.
  React.useLayoutEffect(() => {
    if (!isScreenShotOpen || dynamicTypes.has(trackModel.type)) return;
    if (
      recovering || isLoading || !viewComponent || !caches[id] || caches[id].error ||
      fetchError.current || !trackOptionMap[trackModel.type]
    ) {
      sentScreenshotData({ trackId: id, skipped: true });
      return;
    }

    const { trackState, genesArr, xvaluesData, placeFeature } = viewComponent.drawInputs;
    // Copy the stitched window wrappers, not the potentially large datasets.
    // Panning can delete dataCache from a wrapper when it goes out of range.
    const rows = Array.isArray(genesArr) && genesArr[0]?.dataCache !== undefined
      ? genesArr.map(window => ({ ...window }))
      : genesArr;
    sentScreenshotData({
      trackId: id,
      trackModel: new TrackModel(trackModel),
      // Capture only the visible cells, in display order. Resolve custom colors
      // here while the boxes still have their live theme and CSS variables.
      metadataCells: Array.from(
        metadataRef.current?.querySelectorAll<HTMLElement>("[data-metadata-term]") ?? [],
        cell => ({
          term: cell.dataset.metadataTerm,
          value: cell.dataset.metadataValue || "",
          color: getComputedStyle(cell).backgroundColor,
        }),
      ),
      configOptions: { ...getConfigOptions(), forceSvg: true },
      trackState: { ...trackState },
      genesArr: rows,
      xvaluesData,
      placeFeature,
      visData: viewComponent.visData,
      genomeName: genomeConfig.genome.getName(),
      genomeConfig,
      windowWidth,
      legendWidth,
      svgHeight: svgHeight.current,
      basesByPixel: basePerPixel,
    });
  }, [isScreenShotOpen]);

  // Keep the retry message upright even if the data plot is flipped.
  const flipPlot = trackModel.flip && !fetchError.current;

  const hiddenCount = recovering || isLoading ? 0 : viewComponent?.numHidden;

  // MARK: RENDER
  return (
    <div
      data-eg-track-row={trackModel.id}
      data-eg-legend-width={legendWidth}
      aria-busy={isLoading}
      style={{
        display: "flex",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "sticky",
          left: 0,
          alignSelf: "stretch",
          flexShrink: 0,
          transform: "translate3d(var(--eg-legend-x, 0px), 0, 0)",
          display: recovering ? "flex" : undefined,
          zIndex: recovering ? 11 : 2,
          pointerEvents: "none",
        }}
      >
        <div
          className={trackModel.isSelected
            ? "Track-border-container Track-selected-border"
            : "Track-border-container"}
          style={{ width: windowWidth + legendWidth, right: "auto" }}
        />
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
                : "var(--font-color)",

            pointerEvents: "auto",
          }}
        >
          <TrackLegend
            trackModel={trackModel}
            height={
              recovering ? RECOVERY_HEIGHT : legend?.height ??
              (fetchError.current
                ? 40
                : getConfigOptions().displayMode === "full" ||
                    getConfigOptions().displayMode === "detail" ||
                    (svgHeight.current &&
                      getConfigOptions().displayMode === "auto")
                  ? svgHeight.current
                  : getConfigOptions().height)
            }
            hiddenItems={hiddenCount ? {
              count: hiddenCount,
              xOffset: windowWidth / 2 + legendWidth - (15 * metaSets.terms.length - 1),
            } : undefined}
            axisScale={legend?.axisScale}
            axisLegend={legend?.axisLegend}
            label={trackModel.options?.label ?? legend?.label ?? ""}
            forceSvg={legend?.forceSvg}
            trackViewRegion={legend?.trackViewRegion}
            selectedRegion={legend?.selectedRegion}
            trackWidth={legend?.trackWidth}
            noShiftFirstAxisLabel={legend?.noShiftFirstAxisLabel}
            legendWidth={legendWidth}
          />
          {!recovering && legend?.reverseStrandLegendProps && (
            <TrackLegend
              {...legend.reverseStrandLegendProps}
              legendWidth={legendWidth}
            />
          )}
        </div>
        {recovering && (
          <div
            data-eg-local-file-recovery=""
            data-eg-track-controls=""
            onPointerDown={event => event.stopPropagation()}
            onKeyDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
            onContextMenu={event => event.stopPropagation()}
            style={{
              display: "flex",
              alignItems: "center",
              minHeight: RECOVERY_HEIGHT,
              width: Math.max(0, windowWidth - 15 * metaSets.terms.length),
              pointerEvents: "auto",
              cursor: "default",
              touchAction: "pan-y",
              backgroundColor: "var(--bg-color)",
            }}
          >
            {recovery}
          </div>
        )}
        {isLoading && (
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
            legendWidth={legendWidth}
          >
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
          </Loading>
        )}

        <div
          ref={metadataRef}
          style={{
            position: "absolute",
            top: 0,
            zIndex: 3,
            pointerEvents: "auto",
            height: recovering ? "100%" : fetchError.current
              ? 40
              : getConfigOptions().displayMode === "full"
                ? svgHeight.current
                : !getConfigOptions().isCombineStrands &&
                    trackModel.type === "methylc"
                  ? getConfigOptions().height * 2
                  : getConfigOptions().height,
            left:
              windowWidth + (legendWidth - (15 * metaSets.terms.length - 1)), // add legendwidth to push element to correct position but need to subtract 15 and * number of terms because width of colorbox
          }}
        >
          <MetadataIndicator
            track={trackModel}
            terms={metaSets.terms}
            onClick={onColorBoxClick}
            height={
              recovering ? "100%" : fetchError.current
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
      </div>

      {!recovering && <div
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
          left: 0,
          //  + viewComponent?.xOffset || 0,
        }}
      >
        <div
          style={{
            position: "absolute",
            lineHeight: fetchError.current ? "normal" : 0,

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
              data-track-flipped={flipPlot || undefined}
              style={{
                position: "relative",
                overflow: "hidden",
                transform: flipPlot ? "scaleY(-1)" : undefined,
              }}
            >
              {interactionTracks.has(trackModel.type) ? (
                <InteractionGenome.Provider value={isLoading || fetchError.current ? null : genomeConfig}>
                  {viewComponent.component}
                </InteractionGenome.Provider>
              ) : viewComponent.component}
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
      </div>}
    </div>
  );
});

// Subscribe only the detached rows. A busy/retry state change in the file
// picker should not invalidate every cached track in a large session.
export default memo(function TrackRow(props: TrackProps) {
  const track = props.trackModel;
  if (isDisconnectedTrack(track)) {
    return (
      <LocalFileRecoveryContext.Consumer>
        {render => <TrackFactory {...props} recovery={render?.(String(track.id))} />}
      </LocalFileRecoveryContext.Consumer>
    );
  }
  return <TrackFactory {...props} />;
});
