import { memo, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import isEqual from "lodash/isEqual";
import { getGenomeConfig } from "../models/genomes/allGenomes";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type DisplayedRegionModel from "../models/DisplayedRegionModel";
import OpenInterval from "../models/OpenInterval";
import { generateUUID } from "../util";
import { releaseLocalReader } from "../getLocalData/localFetchTypeMap";
import { SequenceSourceContext } from "../lib/SequenceSourceContext";
import type { SequenceSource } from "../types/track-container";
import PortalContext from "../lib/PortalContext";
import { trackFetchMessage, ZOOM_REQUIRED } from "../getRemoteData/trackFetchError";
import { getDisplayModeFunction, interactionTracks } from "./GenomeView/TrackComponents/displayModeComponentMap";
import { trackOptionMap } from "./GenomeView/TrackComponents/defaultOptionsMap";
import { createClickTooltipMap } from "./GenomeView/TrackComponents/renderClickTooltipMap";
import { TrackFetchError } from "./GenomeView/TrackComponents/TrackFetchError";
import Loading from "./GenomeView/TrackComponents/commonComponents/Loading";
import {
  viewerModel,
  viewerRegion,
  watchViewerTrack,
  type TracksProps,
  type ViewerRequest,
  type ViewerResult,
} from "./viewerData";
import "./GenomeView/track.css";

export type { TracksProps } from "./viewerData";

export interface GenomeViewerProps {
  genomeName: string;
  /** Omit to display the assembly's default tracks. */
  tracks?: TracksProps[];
  viewRegion?: string;
  /** Plot width excluding the legend. By default the viewer fits its container. */
  windowWidth?: number;
  customGenome?: GenomeConfig;
  sequenceSource?: SequenceSource;
  onTrackError?: (error: { name: string; message: string }) => void;
}

const LEGEND_WIDTH = 120;

function usePlotWidth(container: HTMLElement | null, width?: number) {
  const [measured, setMeasured] = useState(0);
  useEffect(() => {
    if (!container || width) return;
    function measure() {
      const size = container!.clientWidth;
      if (size > 0) setMeasured(Math.max(1, size - LEGEND_WIDTH));
    }
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(container);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [container, width]);
  return width || measured;
}

interface RowProps {
  track: TracksProps;
  index: number;
  config: GenomeConfig;
  region: DisplayedRegionModel;
  width: number;
  container: HTMLElement;
  onTrackError?: GenomeViewerProps["onTrackError"];
}

// One slow or missing track must not block the ruler or other rows.
function ViewerRow({ track, index, config, region, width, container, onTrackError }: RowProps) {
  // Inline track definitions are common in JSX. Reuse the same request across
  // parent renders when only the JavaScript object identity changed.
  const [definition, setDefinition] = useState(track);
  if (!isEqual(track, definition)) setDefinition(track);
  const [result, setResult] = useState<ViewerResult>();
  const [retry, setRetry] = useState<ViewerRequest>();
  const [tooltip, setTooltip] = useState<ReactNode>(null);
  const report = useRef(onTrackError);
  useEffect(() => { report.current = onTrackError; }, [onTrackError]);
  const model = useMemo(() => {
    const type = definition.type.toLowerCase();
    const defaults = trackOptionMap[type]?.defaultOptions;
    return viewerModel(definition, index, generateUUID(), {
      ...defaults,
      trackManagerRef: interactionTracks.has(type) ? container : null,
    });
  }, [definition, index, container]);

  useEffect(() => () => {
    if (model.fileObj) releaseLocalReader(model.id);
    model.tracks?.forEach(child => { if (child.fileObj) releaseLocalReader(child.id); });
  }, [model]);

  // Most readers return raw records for the interval. Only binned readers and
  // scale-dependent zoom prompts need a new request when the container resizes.
  const sourceWidth = ["hic", "dynamichic", "bigbed", "bigbedcolor", "repeatmasker", "rmskv2", "jaspar"]
    .includes(model.type) ? width : undefined;
  const request = useMemo(() => ({
    region,
    model,
    genomeName: config.genome.getName(),
    width,
    reload: retry?.region === region && retry.model === model,
  }), [config, model, region, sourceWidth, retry]);

  useEffect(() => {
    setTooltip(null);
    return watchViewerTrack(request, setResult);
  }, [request]);

  const current = result?.request === request ? result : null;
  const drawn = useMemo(() => {
    if (!current || current.error) return { error: current?.error };
    const viewWindow = new OpenInterval(0, width);
    const visData = { visWidth: width, visRegion: region, viewWindow, viewWindowRegion: region };
    const options = trackOptionMap[model.type];
    const onClose = () => setTooltip(null);
    function renderTooltip(
      event: MouseEvent, feature: any, bs?: unknown, mode?: string,
      onCount?: number, onPct?: number, total?: number,
    ) {
      const type = model.type === "modbed"
        ? mode === "bar" ? "barModbed" : "normModbed"
        : model.type;
      const render = createClickTooltipMap(container)[type];
      if (!render) return;
      const bounds = container.getBoundingClientRect();
      setTooltip(render({
        feature,
        gene: feature,
        snp: feature,
        vcf: feature,
        bs, onCount, onPct, total,
        trackModel: model,
        pageX: event.clientX - bounds.left,
        pageY: event.clientY - bounds.top,
        name: request.genomeName,
        onClose,
        isThereG3dTrack: false,
        configOptions: model.options,
      }));
    }

    try {
      // The shared renderer formats records lazily. Rebuild its draw state on
      // resize and keep the fetched records and tooltip handlers intact.
      const svg = getDisplayModeFunction({
        genomeName: request.genomeName,
        genomeConfig: config,
        genesArr: current.records,
        trackState: { ...visData, visData, startWindow: 0 },
        trackModel: model,
        windowWidth: width,
        legendWidth: LEGEND_WIDTH,
        basesByPixel: region.getWidth() / width,
        configOptions: model.options,
        getGenePadding: options?.getGenePadding,
        ROW_HEIGHT: options?.ROW_HEIGHT,
        renderTooltip,
        onClose,
        onHideToolTip: onClose,
      });
      return { element: svg && "numHidden" in svg ? svg.component : svg };
    } catch (error) {
      return { error: trackFetchMessage(error, "Could not draw track data") };
    }
  }, [current, request, config, model, region, container, width]);

  const error = drawn.error;
  useEffect(() => {
    if (error && error !== ZOOM_REQUIRED) {
      report.current?.({ name: model.name, message: error });
    }
  }, [error, model]);

  return (
    <div
      data-track-flipped-row={(!error && model.flip) || undefined}
      style={{ borderBottom: "1px solid #d3d3d3", width: width + LEGEND_WIDTH }}
    >
      {!current || error ? (
        <div style={{ display: "flex", alignItems: "center" }}>
          <span style={{ width: LEGEND_WIDTH, overflowWrap: "anywhere" }}>{model.label}</span>
          <div data-eg-track-status="" style={{ width, height: 40, display: "grid", placeItems: "center" }}>
            {error ? (
              <TrackFetchError
                width={width}
                windowWidth={width}
                message={error}
                onRetry={() => setRetry(request)}
              />
            ) : <Loading label={model.label} />}
          </div>
        </div>
      ) : (
        <>{drawn.element}{tooltip}</>
      )}
    </div>
  );
}

const GenomeViewer = memo(function GenomeViewer({
  genomeName, tracks, viewRegion, windowWidth, customGenome, sequenceSource, onTrackError,
}: GenomeViewerProps) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const width = usePlotWidth(container, windowWidth);
  const config = useMemo(() => customGenome ?? getGenomeConfig(genomeName), [customGenome, genomeName]);
  const region = useMemo(() => config && viewerRegion(config, viewRegion ?? config.defaultRegion), [config, viewRegion]);
  const rows = tracks ?? config?.defaultTracks;
  if (!config) return <div role="alert">Invalid genome</div>;
  if (!region) return <div role="alert">Invalid region</div>;
  if (!Array.isArray(rows) || rows.some(row => typeof row?.type !== "string")) {
    return <div role="alert">Invalid data source</div>;
  }

  return (
    <div ref={setContainer} style={{ position: "relative", minWidth: 0, width: "100%" }}>
      <PortalContext.Provider value={container}>
        <SequenceSourceContext.Provider value={sequenceSource}>
          {container && width > 0 && rows.map((track, index) => (
            <ViewerRow
              key={track.id ?? index}
              track={track}
              index={index}
              config={config}
              region={region}
              width={width}
              container={container}
              onTrackError={onTrackError}
            />
          ))}
        </SequenceSourceContext.Provider>
      </PortalContext.Provider>
    </div>
  );
});

export default GenomeViewer;
