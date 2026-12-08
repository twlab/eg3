import React from "react";

import { ScaleLinear } from "d3-scale";
import { select } from "d3-selection";
import { axisLeft } from "d3-axis";
import { format } from "d3-format";
import { TranslatableG } from "../geneAnnotationTrackComponents/TranslatableG";
import TrackModel from "../../../../models/TrackModel";
import { BASE_COLORS, Sequence } from "../GenomeAlignComponents/Sequence";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import { LEGEND_INSET, nameLines, placeWords } from "./legendFit";
import type { LegendLine } from "./legendFit";
import { LegendPanel, LegendWords, legendMeasure, monoUnit } from "./LegendPanel";

import "./TrackLegend.css";

/** What a legend's y-axis is drawn from. */
export interface LegendAxisProps {
  height: number;
  axisScale?: ScaleLinear<number, number>;
  axisScaleReverse?: ScaleLinear<number, number>;
  hideFirstAxisLabel?: boolean;
  noShiftFirstAxisLabel?: boolean;
}

interface TrackLegendProps {
  trackModel: TrackModel; // Track metadata
  width?: number; // Legend width
  height: number; // Legend height
  forceSvg?: any;
  axisScale?: ScaleLinear<number, number>; // A d3 scale function, used for drawing axes
  axisScaleReverse?: ScaleLinear<number, number>; // A d3 scale function, used for drawing axes
  style?: object;
  trackWidth?: number;
  trackViewRegion?: DisplayedRegionModel;
  hideFirstAxisLabel?: boolean;
  noShiftFirstAxisLabel?: boolean;
  selectedRegion?: DisplayedRegionModel; // the region for viewing, without expansion
  axisLegend?: any;
  label?: string;
  legendWidth?: number;
  /** A short line at the panel's foot. */
  note?: string;
  /** A line over the name, bold: the reference's name over the ruler's
      contig, in the pangenome view with the gaps shown. */
  over?: string;
  /** A track drawn on two strands (methylC): the second strand's axis, under
      the first on the same panel. */
  reverseStrandLegendProps?: LegendAxisProps & { [key: string]: any };
  /** The pangenome view: the panel is glass in this colour, a haplotype's
      bar's, with the edge in `ring`; `orb` leads the name. */
  tone?: string;
  ring?: string;
  orb?: string;
  /** The words' colour on a toned panel. */
  ink?: string;
  /** No room under the track: the cell is the drawing's height, not 2 px
      more (the pangenome's own tracks; the user, 2026-12-06: "remove the
      slight bottom padding below each track"). */
  flush?: boolean;
}

// const NUM_TICKS_SUGGESTION = 2;
export const AXIS_WIDTH = 32;

/**
 * Draws a legend's y-axis into an svg group: d3's left axis on the scale,
 * labelled at its two ends, inside its span; and a second, reversed axis
 * under it for a track drawn on two strands.
 */
export function drawLegendAxis(gNode: any, props: LegendAxisProps) {
  if (gNode && props.axisScale) {
    while (gNode.hasChildNodes()) {
      // Believe it not, there's no function that removes all child nodes.
      (gNode.lastChild as Element).remove();
    }

    const axis = axisLeft(props.axisScale);
    // axis.ticks(NUM_TICKS_SUGGESTION);
    const axisDomain = props.axisScale.domain();

    if (!axisDomain.includes(NaN)) {
      if (axisDomain[0] > 1000) {
        axis.tickValues(axisDomain).tickFormat(format(".3s"));
      } else {
        axis.tickValues(axisDomain); //.tickFormat(format("d"));
      }
    }
    const dy0 =
      props.axisScaleReverse || props.noShiftFirstAxisLabel
        ? "0.32em"
        : "-0.1em";
    if (axisDomain[0] !== axisDomain[1]) {
      select(gNode).append("g").call(axis);
    }
    select(gNode)
      .selectAll("text")
      .filter((d, i) => i === 0)
      .attr("dy", "0.8em");
    select(gNode)
      .selectAll("text")
      .filter((d, i) => i === 1)
      .attr("dy", dy0);
    if (props.hideFirstAxisLabel) {
      select(gNode)
        .selectAll(".tick")
        .filter((d, i) => i === 0)
        .remove();
    }
    if (props.axisScaleReverse) {
      const axis2 = axisLeft(props.axisScaleReverse);
      // axis2.ticks(NUM_TICKS_SUGGESTION);
      const axis2Domain = props.axisScaleReverse.domain();
      if (!axis2Domain.includes(NaN)) {
        axis2.tickValues(axis2Domain);
      }
      if (axis2Domain[0] !== axis2Domain[1]) {
        select(gNode)
          .append("g")
          .attr("transform", "translate(" + 0 + "," + props.height * 0.5 + ")")
          .call(axis2)
          .selectAll(".tick")
          .filter((d) => d === 0)
          .remove();
      }
      select(gNode)
        .selectAll("text")
        .filter((d, i) => i === 2)
        .attr("dy", "-0.1em");
    }
    select(gNode).selectAll("text").attr("class", "svg-text-bg");
    select(gNode).selectAll("line").attr("class", "svg-line-bg");
    select(gNode).selectAll("path").attr("class", "svg-line-bg");
  }
}

/** How tall a track's cell of the legend column is: its height, the second
    strand's under it, and 2 px, except a one-strand methylC track, which
    takes its height and no more. No track moved when the legend became a
    panel: these are the heights the column's boxes had. A `flush` cell
    (the pangenome's own tracks) takes no 2 px either. */
export function legendCellHeight(props: {
  height?: number;
  trackModel?: any;
  axisScaleReverse?: any;
  reverseStrandLegendProps?: { height?: number };
  flush?: boolean;
}): number {
  const height = props?.height;
  if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) {
    return 0;
  }
  const first = props.axisScaleReverse ? height * 0.5 : height;
  const second = props.reverseStrandLegendProps?.height;
  if (typeof second === "number" && second > 0) {
    return secondAxisTop(props) + second + (props.flush ? 0 : 2);
  }
  return first + (props.flush || props.trackModel?.type === "methylc" ? 0 : 2);
}
/** Where the second strand's axis starts. */
const secondAxisTop = (props: {
  height?: number;
  trackModel?: any;
  axisScaleReverse?: any;
}) =>
  (props.axisScaleReverse ? props.height! * 0.5 : props.height!) +
  (props.trackModel?.type === "methylc" ? 0 : 2);

/** The ruler's key: the chromosome on screen (two joined by a dash when
    the region spans them; gaps left out), and whether a base is wide
    enough to be drawn as its letter, which is when the bases' colours
    help. */
function rulerKeyOf(props: TrackLegendProps): { chrom: string; bases: boolean } {
  const { trackViewRegion, selectedRegion, trackWidth } = props;
  if (!trackViewRegion || !selectedRegion) return { chrom: "", bases: false };
  const bases =
    new LinearDrawingModel(trackViewRegion, trackWidth!).basesToXWidth(1) >
    Sequence.MIN_X_WIDTH_PER_BASE;
  const names: string[] = selectedRegion
    .getFeatureSegments()
    .filter((s: any) => s && s.feature.getName() !== "Gap")
    .map((s: any) => s.feature.getName());
  const ends = [names[0], names[names.length - 1]].filter(
    (name, i, all) => name && all.indexOf(name) === i,
  );
  return { chrom: ends.join("–"), bases };
}

/**
 * A track's legend: one glass panel, the whole of the track's cell in the
 * legend column (PLAN-tracks-gaps.md stage 2, in eg3/claude-memory; the
 * mock diagrams/tracks-mock). Its name in monospace letters that fill the
 * panel (legendFit.ts); a value track's axis in the panel's last 32 px,
 * its line 1 px inside the edge.
 *
 * The whole name, the ruler's chromosome and a matplot's tracks are also
 * kept as text that is read and not seen (TrackLegend-label, -chrLabel,
 * -subLabels): the screenshot and the test tools read them there, whole,
 * however the panel wrapped or cut the words.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
class TrackLegend extends React.PureComponent<TrackLegendProps> {
  private gNode: any = null;
  private gNode2: any = null;

  constructor(props: TrackLegendProps) {
    super(props);
    this.handleRef = this.handleRef.bind(this);
    this.handleRef2 = this.handleRef2.bind(this);
  }

  componentDidMount() {
    this.drawAxis();
  }

  componentDidUpdate(prevProps: TrackLegendProps) {
    if (
      this.props.axisScale !== prevProps.axisScale ||
      this.props.noShiftFirstAxisLabel !== prevProps.noShiftFirstAxisLabel ||
      this.props.height !== prevProps.height ||
      this.props.reverseStrandLegendProps?.axisScale !==
        prevProps.reverseStrandLegendProps?.axisScale
    ) {
      this.drawAxis();
    }
  }

  handleRef(node: SVGGElement) {
    this.gNode = node;
  }
  handleRef2(node: SVGGElement) {
    this.gNode2 = node;
  }

  drawAxis() {
    drawLegendAxis(this.gNode, this.props);
    if (this.props.reverseStrandLegendProps) {
      drawLegendAxis(this.gNode2, this.props.reverseStrandLegendProps);
    }
  }

  render() {
    const {
      trackModel,
      height,
      axisScale,
      style,
      axisScaleReverse,
      label,
      note,
      tone,
      ring,
      orb,
      ink,
    } = this.props;
    if (height <= 0) {
      return null;
    }
    const reverse = this.props.reverseStrandLegendProps;
    const second = reverse?.axisScale && reverse.height > 0 ? reverse : null;
    const width = this.props.legendWidth ? this.props.legendWidth : 120;
    const cell = legendCellHeight({
      ...this.props,
      reverseStrandLegendProps: second ?? undefined,
    });
    /* The panel leaves 1 px of the cell under it, so two tracks' panels
       never touch. */
    const tall = Math.max(1, cell - 1);
    const axisHeight = axisScaleReverse ? height * 0.5 : height;

    const isRuler = trackModel.type === "ruler";
    const key = isRuler ? rulerKeyOf(this.props) : { chrom: "", bases: false };
    const name = isRuler
      ? key.chrom
        ? ""
        : (trackModel?.options?.label ?? "")
      : trackModel?.options?.label
        ? trackModel.options.label
        : label
          ? label
          : "";
    /* A matplot's or a dynamic track's own tracks, each in its colour. */
    const subTracks: Array<{ name: string; color: string }> =
      trackModel.type in { matplot: "", dynamic: "", dynamicbed: "" } &&
      trackModel.tracks?.length
        ? trackModel.tracks.map((track: any) => ({
            name: track?.label || track?.options?.label || track?.name || "",
            color: track?.options?.color || "blue",
          }))
        : [];

    /* The words: beside the axis when there is one. */
    const fit = {
      maxW: width - (axisScale ? AXIS_WIDTH : 0) - 2 * LEGEND_INSET,
      led: !!orb,
      unit: monoUnit(),
      measure: legendMeasure(),
    };
    const over = this.props.over;
    const make = (size: number): LegendLine[] => [
      ...(over ? [[{ text: over, bold: true }]] : []),
      ...nameLines(String(key.chrom || name), size, fit),
      ...subTracks.flatMap((track) =>
        nameLines(track.name, size, { ...fit, led: false }).map((line) =>
          line.map((piece) => ({
            text: piece.text,
            color: track.color,
          })),
        ),
      ),
    ];
    const under = (note ? 12 : 0) + (key.bases ? 13 : 0);
    const placed = placeWords(make, tall, { ...fit, under });
    const selected = !!trackModel.isSelected;

    return (
      <div
        style={{
          display: "flex",
          position: "relative",
          width,
          height: cell,
          zIndex: 10,
          ...style,
        }}
      >
        <LegendPanel
          className="TrackLegend-wrap"
          width={width}
          height={tall}
          tone={tone}
          ring={ring}
          selected={selected}
          color={
            trackModel.options?.legendFontColor
              ? trackModel.options.legendFontColor
              : selected
                ? undefined
                : ink
          }
          title={[
            isRuler ? "Ruler" : name,
            key.chrom,
            ...subTracks.map((track) => track.name),
          ]
            .filter(Boolean)
            .join("\n")}
        >
          <span aria-hidden="true">
            <LegendWords placed={placed} orb={orb} />
          </span>
          {/* Read, not seen: the whole words. */}
          {name && !isRuler ? (
            <span className="TrackLegend-label LegendPanel-read">{name}</span>
          ) : null}
          {key.chrom ? (
            <span className="TrackLegend-chrLabel LegendPanel-read">
              {key.chrom}
            </span>
          ) : null}
          {subTracks.length ? (
            <span className="TrackLegend-subLabels LegendPanel-read">
              {subTracks.map((track, i) => (
                <span key={i} style={{ color: track.color }}>
                  {track.name}
                </span>
              ))}
            </span>
          ) : null}
          {key.bases ? (
            <span
              className="LegendPanel-bases"
              style={{ bottom: note ? 14 : 2 }}
              aria-hidden="true"
            >
              {Object.entries(BASE_COLORS).map(([base, color]) => (
                <span key={base} style={{ backgroundColor: color as string }}>
                  {base}
                </span>
              ))}
            </span>
          ) : null}
          {note ? (
            <span
              className="TrackLegend-note LegendPanel-note"
              style={{ bottom: 2 }}
              title={note}
            >
              {note}
            </span>
          ) : null}
          {axisScale ? (
            <svg
              className="LegendPanel-axis"
              width={AXIS_WIDTH}
              height={axisHeight}
            >
              <TranslatableG innerRef={this.handleRef} x={AXIS_WIDTH - 1} />
            </svg>
          ) : null}
          {second ? (
            <svg
              className="LegendPanel-axis"
              width={AXIS_WIDTH}
              height={second.height}
              style={{ top: secondAxisTop(this.props) }}
            >
              <TranslatableG innerRef={this.handleRef2} x={AXIS_WIDTH - 1} />
            </svg>
          ) : null}
        </LegendPanel>
      </div>
    );
  }
}

export default TrackLegend;
