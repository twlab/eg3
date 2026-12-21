import { useLayoutEffect, useEffect, useRef, useState, memo, useContext } from "react";
import PortalContext from "../../../../../lib/PortalContext";
import "./Tooltip.css";
import AlignmentSequence from "../../GenomeAlignComponents/AlignmentCoordinate";
import HorizontalFragment from "../../GenomeAlignComponents/HorizontalFragment";
import GenomicCoordinates from "../numerical/GenomicCoordinates";
import TrackModel from "../../../../../models/TrackModel";
import { getContrastingColor } from "../../../../../models/util";
import sortBy from "lodash/sortBy";
import truncate from "lodash/truncate";
import pointInPolygon from "point-in-polygon";
interface HoverToolTipProps {
  data: any;
  windowWidth: number;
  trackIdx?: number;
  length?: number;
  side?: string;
  trackType: keyof typeof getHoverTooltip;
  trackModel?: TrackModel;
  height: number;
  viewRegion?: any;
  unit?: string | undefined;
  data2?: any;
  hasReverse?: boolean;
  options?: any;
  legendWidth?: any;
  viewWindow?: any;
  scale?: any;
  xAlias?: any;
}
import { sameLoci } from "../../../../../models/util";
import ReactDOM from "react-dom";
import { memberColor } from "../../../../../models/dynamicTrack";

type HoverData = Record<string, any>;

function signalTooltip(
  { trackModel, data, data2, hasReverse, relativeX, width, viewRegion, unit, options }: HoverData,
  kind: "numerical" | "series" | "dbedgraph",
) {
  const index = Math.round(relativeX);
  const title = trackModel?.options?.label || trackModel?.label || trackModel?.name;
  const primary = options?.color || trackModel?.options?.color || "blue";
  const single = kind === "numerical" && !hasReverse;
  const value = (n: unknown) => typeof n === "number" && Number.isFinite(n)
    ? <strong>{n.toFixed(2)}{unit && <small> {unit}</small>}</strong>
    : <span className="eg-signal-missing">No data</span>;
  const swatch = (color: string) => <span aria-hidden="true" className="eg-signal-swatch" style={{ backgroundColor: color }} />;
  const row = (key: number, label: string, color: string, n: unknown) => (
    <div key={key} className="eg-signal-row">
      {swatch(color)}<span>{label}</span>{value(n)}
    </div>
  );
  const array = kind === "dbedgraph" ? data?.[index] : undefined;
  return {
    toolTip: (
      <div className="eg-signal">
        <div className="eg-signal-title">
          {single && swatch(primary)}
          <span>{title}</span>
          {single && value(data?.[index])}
        </div>
        {kind === "numerical" && hasReverse && <>
          {row(0, "Forward", primary, data?.[index])}
          {row(1, "Reverse", options?.color2 || "darkorange", data2?.[index])}
        </>}
        {kind === "series" && data?.map((series: number[], i: number) => {
          const member = trackModel.tracks?.[i];
          const label = options?.dynamicLabels?.[i] || member?.options?.label || member?.label || member?.name;
          return row(i, label || `Frame ${i + 1}`, memberColor(trackModel, i), series?.[index]);
        })}
        {kind === "dbedgraph" && <div className="eg-signal-array">
          {Array.isArray(array) && array.some(Number.isFinite) ? JSON.stringify(array) : "No data"}
        </div>}
        <div className="eg-signal-locus">
          <GenomicCoordinates viewRegion={viewRegion} width={width} x={relativeX} />
        </div>
      </div>
    ),
  };
}


export const getHoverTooltip = {
  ruler: function getTooltip(dataObj: { [key: string]: any }) {
    return {
      toolTip: (
        <div>
          <div className="Tooltip-minor-text">
            <GenomicCoordinates
              viewRegion={dataObj.viewRegion}
              width={Math.round(dataObj.width)}
              x={dataObj.relativeX}
            />
          </div>
        </div>
      ),
    };
  },

  numerical: (data: HoverData) => signalTooltip(data, "numerical"),
  qbed: function getTooltip(dataObj: { [key: string]: any }) {
    function formatCards(quanta: any[]) {
      const head = (
        <thead>
          <tr>
            <th scope="col">Value</th>
            <th scope="col">Strand</th>
            <th scope="col">Annotation</th>
          </tr>
        </thead>
      );
      const rows = quanta.slice(0, 10).map((quantum, i) => (
        <tr key={i}>
          <td>{quantum.value}</td>
          <td>{quantum.strand}</td>
          <td>
            {truncate(quantum.annotation, {
              length: 75,
              separator: /[,; ]/,
            })}
          </td>
        </tr>
      ));
      return (
        <table className="table table-striped table-sm">
          {head}
          <tbody>{rows}</tbody>
        </table>
      );
    }

    function nearestCards(
      quanta: any[],
      relativeX: number,
      relativeY: number,
      radius: number,
    ) {
      const distances = quanta.map(
        (quantum) =>
          Math.pow(relativeX - (quantum.relativeX || 0), 2) +
          Math.pow(relativeY - (quantum.relativeY || 0), 2),
      );

      const mindist = Math.min(...distances);
      if (mindist < radius * radius) {
        return quanta.filter((_, i) => distances[i] === mindist);
      } else {
        return [];
      }
    }
    const {
      trackModel,
      viewRegion,
      width,

      data,
      relativeY,
      relativeX,
    } = dataObj;
    const { markerSize } = dataObj.options;

    let quanta: any[] = [];

    for (let i = relativeX - markerSize; i <= relativeX + markerSize; i++) {
      quanta = quanta.concat(data[i]);
    }

    if (quanta !== undefined && quanta.length > 0) {
      const nearest = nearestCards(quanta, relativeX, relativeY, markerSize);
      if (nearest.length > 0) {
        return {
          toolTip: (
            <div>
              <div className="Tooltip-minor-text">
                <GenomicCoordinates
                  viewRegion={viewRegion}
                  width={width}
                  x={relativeX}
                />
              </div>
              <div className="Tooltip-minor-text">
                {trackModel.getDisplayLabel()}
              </div>
              <div className="Tooltip-minor-text">{formatCards(nearest)}</div>
            </div>
          ),
        };
      }
    }
  },
  dbedgraph: (data: HoverData) => signalTooltip(data, "dbedgraph"),
  dynamichic: function getTooltip(dataObj: { [key: string]: any }) {
    const { data, relativeX, relativeY } = dataObj;

    const findPolygon = (x, y) => {
      const polygons: Array<any> = [];
      for (const hmData of data) {
        for (const item of hmData) {
          if (pointInPolygon([x, y], item.points)) {
            polygons.push(item);
            break;
          }
        }
      }
      return polygons;
    };

    const polygon = findPolygon(relativeX, relativeY);

    if (polygon.length) {
      return {
        toolTip: (
          <div>
            {polygon.map((polygon: any, i) => (
              <div key={i}>
                <div>
                  <strong>{polygon.label}</strong>
                </div>
                <div>Locus1: {polygon.interaction.locus1.toString()}</div>
                <div>Locus2: {polygon.interaction.locus2.toString()}</div>
                <div>Score: {polygon.interaction.score}</div>
              </div>
            ))}
          </div>
        ),
      };
    }
  },
  dynamic: (data: HoverData) => signalTooltip(data, "series"),
  modbed: function getTooltip(dataObj: { [key: string]: any }) {
    const x = dataObj.relativeX;
    const index = Math.round(x);
    const pcts = dataObj.scale ? dataObj.scale.pcts : null;
    const item = dataObj.data[index];
    if (!item.count || !pcts) {
      return null;
    }

    return {
      toolTip: (
        <div>
          <div>methylation level: {pcts[index].toFixed(3)}</div>
          <div>
            {item.on} modified base(s)/{item.off} canonical base(s)
          </div>
          <div>{item.count} reads</div>
        </div>
      ),
    };
  },
  matplot: (data: HoverData) => signalTooltip(data, "series"),
  boxplot: function getTooltip(dataObj: { [key: string]: any }) {
    const { trackModel, viewRegion, width, unit, data, xAlias, relativeX } =
      dataObj;
    if (!data || !xAlias) {
      return null;
    }
    const value = data[xAlias[Math.round(relativeX)]];
    const content = value ? (
      <div className="Tooltip-major-text" style={{ marginRight: 3 }}>
        <div>Total values: {value.count}</div>
        <div>Low: {value.min}</div>
        <div>High: {value.max}</div>
        <div>Quantile 1: {value.q1}</div>
        <div>Quantile 3: {value.q3}</div>
        <div>Median: {value.median}</div>
      </div>
    ) : (
      "(no data)"
    );
    return {
      toolTip: (
        <div>
          <div>
            {content}
            {unit && <span className="Tooltip-minor-text">{unit}</span>}
          </div>
          <div className="Tooltip-minor-text">
            <GenomicCoordinates
              viewRegion={viewRegion}
              width={width}
              x={relativeX}
            />
          </div>
          <div className="Tooltip-minor-text">
            {trackModel.getDisplayLabel()}
          </div>
        </div>
      ),
    };
  },
  methyc: function getTooltip(dataObj: { [key: string]: any }) {
    const { trackModel, viewRegion, width, options } = dataObj;
    let strandsAtPixel = dataObj.data[Math.round(dataObj.relativeX)];
    if (!strandsAtPixel) {
      strandsAtPixel =
        typeof strandsAtPixel === "number" && !Number.isNaN(strandsAtPixel)
          ? strandsAtPixel.toFixed(2)
          : "(no data)";
    }
    return {
      toolTip: (
        <div>
          {renderTooltipContentsForStrand(
            strandsAtPixel,
            options.isCombineStrands ? "combined" : "forward",
          )}
          {!options.isCombineStrands &&
            renderTooltipContentsForStrand(strandsAtPixel, "reverse")}
          <div className="Tooltip-minor-text">
            <GenomicCoordinates
              viewRegion={viewRegion}
              width={width}
              x={dataObj.relativeX}
            />
          </div>
          <div className="Tooltip-minor-text">
            {trackModel.getDisplayLabel()}
          </div>
        </div>
      ),
    };
    function getColorsForContext(contextName: string) {
      return (
        dataObj.options.colorsForContext[contextName] || dataObj.options.CG
      );
    }

    function makeBackgroundColorStyle(color: string) {
      return {
        color: getContrastingColor(color),
        backgroundColor: color,
        padding: "0px 3px", // 3px horizontal padding
        borderRadius: 3,
      };
    }

    function renderTooltipContentsForStrand(strandsAtPixel, strand) {
      const { depthColor, colorsForContext, depthFilter } = dataObj.options;
      const dataAtPixel = strandsAtPixel[strand];

      let details;
      if (dataAtPixel) {
        if (dataAtPixel.depth < depthFilter) {
          return null;
        }
        let dataElements: Array<any> = [];
        // Sort alphabetically by context name first
        const contextValues = sortBy(dataAtPixel.contextValues, "context");
        for (let contextData of contextValues) {
          const contextName = contextData.context;
          const color = (colorsForContext[contextName] || dataObj.options.CG)
            .color;
          dataElements.push(
            <div
              key={contextName + "label"}
              style={makeBackgroundColorStyle(color)}
            >
              {contextName}
            </div>,
            <div key={contextName + "value"}>
              {contextData.value.toFixed(2)}
            </div>,
          );
        }
        details = (
          <div className="MethylCTrack-tooltip-strand-details">
            <div style={makeBackgroundColorStyle(depthColor)}>Depth</div>
            <div>{Math.round(dataAtPixel.depth)}</div>
            {dataElements}
          </div>
        );
      }

      return (
        <div key={strand} className="MethylCTrack-tooltip-strand">
          <span className="MethylCTrack-tooltip-strand-title">{strand}</span>
          {details || <div className="Tooltip-minor-text">(No data)</div>}
        </div>
      );
    }
  },
  interactionHeatmap: function getToolTip(dataObj) {
    const polygon = findPolygon(dataObj.relativeX, dataObj.relativeY);

    function renderTooltip() {
      if (polygon) {
        let { xSpan1, xSpan2 } = polygon;

        const left = xSpan1.start;
        const right = xSpan2.start;

        const leftBeamPos =
          left - dataObj.viewWindow.start + dataObj.legendWidth + "px";
        const rightBeamPos =
          right - dataObj.viewWindow.start + dataObj.legendWidth + "px";
        const leftWidth = Math.max(xSpan1.getLength(), 1);
        const rightWidth = Math.max(xSpan2.getLength(), 1);

        return (
          <>
            <div
              id="beamLeft"
              style={{
                position: "absolute",
                display: "block",
                // 20 px is the padding in genome Root  if you include borders in css you also have to account for border left and border right so border: 1px we have to add 2px here

                left: leftBeamPos,
                width: leftWidth + "px",
                height: "100%",

                zIndex: 1000,
              }}
            >
              <div id="beamLeftInner"></div>
            </div>
            <div
              id="beamRight"
              style={{
                position: "absolute",
                display: "block",
                // 20 px is the padding in genome Root  if you include borders in css you also have to account for border left and border right so border: 1px we have to add 2px here

                left: rightBeamPos,
                width: rightWidth + "px",
                height: "1000",
                zIndex: 1000,
              }}
            >
              <div id="beamRightInner"></div>
            </div>
          </>
        );
      } else {
        return null;
      }
    }

    function findPolygon(x, y) {
      for (const item of dataObj.data) {
        if (pointInPolygon([x, y], item.points)) {
          return item;
        }
      }
      return null;
    }

    let beamElements = renderTooltip();

    return beamElements
      ? {
          beams: beamElements,
          toolTip: (
            <div>
              {polygon.interaction.name && <div>{polygon.interaction.name}</div>}
              <div>
                Locus1:{" "}
                {polygon.interaction.locus1.chr +
                  ":" +
                  polygon.interaction.locus1.start +
                  "-" +
                  polygon.interaction.locus1.end}
              </div>
              <div>
                Locus2:{" "}
                {polygon.interaction.locus2.chr +
                  ":" +
                  polygon.interaction.locus2.start +
                  "-" +
                  polygon.interaction.locus2.end}
              </div>
              <div>Score: {polygon.interaction.score}</div>
            </div>
          ),
        }
      : null;
  },
  interactionArc: function getToolTip(dataObj: { [key: string]: any }) {
    function renderTooltip(relativeX: number, relativeY: number) {
      if (dataObj.options.greedyTooltip) {
        const arcs = findArcs(relativeX, relativeY);
        if (arcs.length) {
          const sortedArcs = sortBy(arcs, (arc) => arc[4].score);
          // const tops =
          //     sortedArcs.length > 2
          //         ? sortedArcs.slice(sortedArcs.length - 3, sortedArcs.length).reverse()
          //         : sortedArcs.reverse();
          const tops: any = [];
          for (
            let j = sortedArcs.length - 1;
            j >= sortedArcs.length - 6 && j >= 0;
            j--
          ) {
            if (tops.length > 2) {
              break;
            }
            if (tops.length > 0) {
              if (
                sameLoci(
                  sortedArcs[j][4].locus1,
                  tops[tops.length - 1][4].locus2,
                ) &&
                sameLoci(
                  sortedArcs[j][4].locus2,
                  tops[tops.length - 1][4].locus1,
                )
              ) {
                continue;
              }
            }
            tops.push(sortedArcs[j]);
          }
          const divs = tops.map((arc: any, i: number) => {
            return (
              <div key={i}>
                {arc[4].name && <div>{arc[4].name}</div>}
                <div>
                  Locus1:{" "}
                  {arc[4].locus1.chr +
                    ":" +
                    arc[4].locus1.start +
                    "-" +
                    arc[4].locus1.end}
                </div>
                <div>
                  Locus2:{" "}
                  {arc[4].locus2.chr +
                    ":" +
                    arc[4].locus2.start +
                    "-" +
                    arc[4].locus2.end}
                </div>
                <div>Score: {arc[4].score}</div>
              </div>
            );
          });
          return (
            <div>
              <div>{arcs.length} interactions found. Showing top 3:</div>
              <div>{divs}</div>
            </div>
          );
        } else {
          return null;
        }
      } else {
        const arc = findArc(relativeX, relativeY);

        if (arc) {
          return (
            <div>
              {arc[4].name && <div>{arc[4].name}</div>}
              <div>
                Locus1:{" "}
                {arc[4].locus1.chr +
                  ":" +
                  arc[4].locus1.start +
                  "-" +
                  arc[4].locus1.end}
              </div>
              <div>
                Locus2:{" "}
                {arc[4].locus2.chr +
                  ":" +
                  arc[4].locus2.start +
                  "-" +
                  arc[4].locus2.end}
              </div>
              <div>Score: {arc[4].score}</div>
            </div>
          );
        } else {
          return null;
        }
      }
    }
    function findArc(x: number, y: number) {
      for (const item of dataObj.data) {
        if (
          Math.abs(
            Math.sqrt(Math.pow(x - item[0], 2) + Math.pow(y - item[1], 2)) -
              item[2],
          ) <=
          0.5 * item[3]
        ) {
          return item;
        }
      }
      return null;
    }

    function findArcs(x: number, y: number) {
      const items: Array<any> = [];
      for (const item of dataObj.data) {
        if (
          Math.abs(
            Math.sqrt(Math.pow(x - item[0], 2) + Math.pow(y - item[1], 2)) -
              item[2],
          ) <=
          0.5 * item[3]
        ) {
          items.push(item);
        }
      }
      return items;
    }
    let arcElement = renderTooltip(dataObj.relativeX, dataObj.relativeY);

    return arcElement ? { toolTip: arcElement } : null;
  },

  interactionSquareDisplay: function getToolTip(dataObj: {
    [key: string]: any;
  }) {
    const polygon = findPolygon(dataObj.relativeX, dataObj.relativeY);

    let interaction;
    let xSpan1;
    let xSpan2;
    if (polygon) {
      xSpan1 = polygon.xSpan1;
      xSpan2 = polygon.xSpan2;
      interaction = polygon.interaction;
    }

    function findPolygon(x: number, y: number) {
      for (const item of dataObj.data) {
        if (
          pointInPolygon([x, y], item.pointLeft) ||
          pointInPolygon([x, y], item.pointRight)
        ) {
          return item;
        }
      }
      return null;
    }

    return polygon
      ? {
          toolTip: (
            <div>
              {interaction.name && <div>{interaction.name}</div>}
              <div>
                Locus1:{" "}
                {interaction.locus1.chr +
                  ":" +
                  interaction.locus1.start +
                  "-" +
                  interaction.locus1.end}
              </div>
              <div>
                Locus2:{" "}
                {interaction.locus2.chr +
                  ":" +
                  interaction.locus2.start +
                  "-" +
                  interaction.locus2.end}
              </div>
              <div>Score: {interaction.score}</div>
            </div>
          ),
        }
      : null;
  },
  genomealignFine: function genomeAlignFetch(dataObj: { [key: string]: any }) {
    const { basesPerPixel, primaryGenome, queryGenome } = dataObj.data;
    const drawData = dataObj.data.drawData;

    // Which segment in drawData cusor lands on:
    const indexOfCusorSegment = drawData.reduce(
      (iCusor, x, i) =>
        x.targetXSpan.start < dataObj.relativeX &&
        x.targetXSpan.end >= dataObj.relativeX
          ? i
          : iCusor,
      NaN,
    );
    const cusorSegment = drawData[indexOfCusorSegment];

    const sequenceHalfLength = 10; // The length of alignment in the hoverbox.

    return {
      toolTip: (
        <AlignmentSequence
          alignment={cusorSegment}
          x={dataObj.relativeX}
          halfLength={sequenceHalfLength}
          target={primaryGenome}
          query={queryGenome}
          basesPerPixel={basesPerPixel}
        />
      ),
    };
  },
  genomealignRough: function genomeAlignRoughFetch(dataObj: {
    [key: string]: any;
  }) {
    const RECT_HEIGHT = 15;
    return {
      toolTip: (
        <HorizontalFragment
          windowScrollY={dataObj.windowScrollY}
          height={dataObj.options.height}
          rectHeight={RECT_HEIGHT}
          primaryColor={dataObj.options.primaryColor}
          queryColor={dataObj.options.queryColor}
          segmentArray={dataObj.data}
          strand={dataObj.data.plotStrand}
          viewWindowStart={dataObj.data.primaryVisData.viewWindow.start}
          relativeX={dataObj.relativeX}
        />
      ),
    };
  },
};
function isObjectNotEmpty(data: any): boolean {
  return (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data).length > 0
  );
}

function isArrayNotEmpty(data: any): boolean {
  return Array.isArray(data) && data.length > 0;
}
function isDataValid(data: any): boolean {
  return isObjectNotEmpty(data) || isArrayNotEmpty(data);
}

// MARK: Hover
const HoverTooltip: React.FC<HoverToolTipProps> = memo(function tooltip({
  data,
  windowWidth,
  trackIdx,
  trackType,
  height,
  trackModel,
  viewRegion,
  unit,
  data2,
  hasReverse,
  options,
  viewWindow,
  legendWidth,
  scale,
  xAlias,
}) {
  const targetRef = useRef<HTMLDivElement>(null);
  const portalTarget = useContext(PortalContext);
  const [isVisible, setIsVisible] = useState(false);
  const [rectPosition, setPosition] = useState({
    mouseYPos: 0,
    mouseXPos: 0,
    toolTip: <></>,
    beams: <></>,
  });
  const cardRef = useRef<HTMLDivElement>(null);
  const rough = trackType === "genomealignRough";
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || rough) return;
    // Prefer below and to the right, flipping at the viewport edges.
    const place = (point: number, size: number, limit: number) => {
      const start = point + size + 20 <= limit ? point + 12 : point - size - 12;
      return Math.max(8, Math.min(limit - size - 8, start));
    };
    const { offsetWidth, offsetHeight } = card;
    card.style.left = place(rectPosition.mouseXPos, offsetWidth, document.documentElement.clientWidth) + "px";
    card.style.top = place(rectPosition.mouseYPos, offsetHeight, window.innerHeight) + "px";
  }, [rectPosition, rough]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = targetRef.current!.getBoundingClientRect();

    const dataIdxX = Math.round(e.clientX - rect.left);
    // The overlay follows the plot transform, but its data rows stay in source order.
    const flipped = targetRef.current!.closest(
      "[data-track-flipped], [data-track-flipped-row]",
    );
    const dataIdxY = Math.round((flipped ? rect.bottom - e.clientY : e.clientY - rect.top) + 1);
    // windowwidth going over by 1 pixel because each region pixel array starts at 0

    let trackHoverTooltip: { toolTip: React.ReactElement; beams?: React.ReactElement } | null | undefined;
    try {
      trackHoverTooltip = getHoverTooltip[trackType]({
        data:
          isArrayNotEmpty(data) || (isObjectNotEmpty(data) && isDataValid(data))
            ? data
            : [],
        trackModel,
        data2:
          isArrayNotEmpty(data2) ||
          (isObjectNotEmpty(data2) && isDataValid(data2))
            ? data2
            : [],
        viewRegion,
        width: windowWidth,
        unit,
        relativeX: dataIdxX,
        relativeY: dataIdxY,
        windowScrollY: window.scrollY,
        hasReverse,
        options,
        viewWindow,

        targetRef,
        scale,
        xAlias,
        legendWidth: legendWidth ? legendWidth : 120,
      });
    } catch (err) {
      trackHoverTooltip = {
        toolTip: (
          <div style={{ color: "red" }}>Tooltip error: {String(err)}</div>
        ),
      };
    }

    if (trackHoverTooltip) {
      setPosition({
        mouseYPos: rough ? rect.top : e.clientY,
        mouseXPos: rough ? e.clientX + 10 : e.clientX,
        toolTip: trackHoverTooltip.toolTip,
        beams: trackHoverTooltip.beams ?? <></>,
      });
      setIsVisible(true);
    } else {
      setIsVisible(false);
    }
  };
  useEffect(() => { setIsVisible(false); }, [data]);

  return (
    <div
      key={`tooltip-${trackIdx}`}
      ref={targetRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setIsVisible(false)}
      style={{
        width: windowWidth,
        height: height,
        position: "relative",
        zIndex: -1,
      }}
    >
      {isVisible ? (
        <>
          {trackType === "interactionHeatmap" &&
          options &&
          options.trackManagerRef
            ? (() => {
                try {
                  const tmref: any = options.trackManagerRef;
                  let container: any = null;
                  if (
                    tmref &&
                    typeof tmref === "object" &&
                    Object.prototype.hasOwnProperty.call(tmref, "current")
                  ) {
                    container = tmref.current;
                  } else {
                    container = tmref;
                  }
                  if (
                    container &&
                    (typeof container.appendChild === "function" ||
                      container instanceof Node)
                  ) {
                    return ReactDOM.createPortal(rectPosition.beams, container);
                  }
                } catch (e) {
                  // defensive: fall through
                }
                return "";
              })()
            : ""}

          {ReactDOM.createPortal(
            <div
              ref={cardRef}
              role="tooltip"
              className={rough ? undefined : "eg-track-hover"}
              style={rough ? {
                position: "fixed", top: rectPosition.mouseYPos, left: rectPosition.mouseXPos,
                fontSize: 14, zIndex: 9999, pointerEvents: "none",
              } : undefined}
            >
              {rectPosition.toolTip}
            </div>,
            portalTarget ?? document.body,
          )}
        </>
      ) : (
        ""
      )}
    </div>
  );
});

export default memo(HoverTooltip);
