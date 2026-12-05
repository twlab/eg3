import { blockRing } from "./blockColor";
import { RULER } from "./copyRuler";
import type { CopyRuler, LaneRulers } from "./copyRuler";
import { RULER_H } from "./laneLayout";

import "./CopyRulerView.css";

/* ══════════════════════════════════════════════════════════════════════════
   The rulers over a lane with every row shown, drawn over the lane's data
   at the legend column's right: PLAN-ruler-view.md, in eg3/claude-memory;
   the picture is diagrams/rows-mock. Where everything sits is
   copyRuler.ts's; the room for it in the lane is laneLayout.ts's, and the
   drawing under it leaves that room empty.

   Two lines on one scale. The reference's on top, with the view as a blue
   mark; the haplotype's own below, with a blue mark where each row is on
   screen, a blue line from the view's mark to it, and over it the row's
   pin, numbered as the row's label is. Blue is the view, on both lines;
   a pin is the haplotype's own colour, as its rows' dots are.

   Under the pointer (a row's label, its pin or its mark): only that row's
   line stays, and the other rows' marks and pins fade.
   ══════════════════════════════════════════════════════════════════════════ */

/** The view, on the reference and on the haplotype alike: the highlight's
    blue. */
const VIEW_BLUE = "#2563eb";

function Ruler({ ruler, color, hot, onHot }: { ruler: CopyRuler; color: string; hot: number | null; onHot: (row: number | null) => void }) {
  const markTop = (y: number) => y - RULER.markH / 2;
  /* A row is `off` while another is under the pointer. */
  const off = (row: number) => hot !== null && hot !== row;
  const { view } = ruler.ref;
  /* The view's words stand left of its mark; over its left end where the
     mark starts too near the line's start for them. */
  const wordLeft = view.x0 - 4 >= ruler.x0 + 40;
  return (
    <g transform={`translate(0 ${ruler.top})`} className="pgv-ruler" data-contig={ruler.contig}>
      <line className="pgv-ruler-ref" x1={ruler.ref.x0} x2={ruler.ref.x1} y1={RULER.refY} y2={RULER.refY} />
      {/* From the view's mark to each row's. */}
      {ruler.marks.map((mark) => (
        <line
          key={mark.row}
          className={`pgv-ruler-link${hot === mark.row ? " pgv-ruler-link-hot" : off(mark.row) ? " pgv-ruler-link-off" : ""}`}
          data-row={mark.row}
          x1={view.at}
          y1={RULER.refY + RULER.markH / 2}
          x2={mark.at}
          y2={markTop(RULER.ownY)}
          stroke={VIEW_BLUE}
        />
      ))}
      <rect className="pgv-ruler-view" x={view.x0} y={markTop(RULER.refY)} width={view.x1 - view.x0} height={RULER.markH} rx={1} fill={VIEW_BLUE}>
        <title>{view.title}</title>
      </rect>
      <text className="pgv-ruler-view-word" x={wordLeft ? view.x0 - 4 : view.x0 + 1} y={markTop(RULER.refY) - 2} textAnchor={wordLeft ? "end" : "start"} fill={VIEW_BLUE}>
        in view
      </text>
      <line className="pgv-ruler-own" x1={ruler.x0} x2={ruler.x1} y1={RULER.ownY} y2={RULER.ownY} />
      {ruler.ticks.map((tick) => (
        <g key={tick.label}>
          <line className="pgv-ruler-tick" x1={tick.x} x2={tick.x} y1={RULER.ownY + 8} y2={RULER.ownY + 12} />
          <text className="pgv-ruler-tick-label" x={tick.x} y={RULER.tickLabelY} textAnchor={tick.x > ruler.x1 - 30 ? "end" : tick.x < ruler.x0 + 30 ? "start" : "middle"}>
            {tick.label}
          </text>
        </g>
      ))}
      {/* Where each row is on screen. */}
      {ruler.marks.map((mark) => (
        <rect
          key={mark.row}
          className={`pgv-ruler-mark${off(mark.row) ? " pgv-ruler-faded" : ""}`}
          data-row={mark.row}
          x={mark.x0}
          y={markTop(RULER.ownY)}
          width={mark.x1 - mark.x0}
          height={RULER.markH}
          rx={1}
          fill={VIEW_BLUE}
          onMouseEnter={() => onHot(mark.row)}
          onMouseLeave={() => onHot(null)}
        >
          <title>{mark.title}</title>
        </rect>
      ))}
      {ruler.pins.map((pin) =>
        ruler.crowded ? (
          <circle key={pin.row} className={`pgv-ruler-pin-small${off(pin.row) ? " pgv-ruler-faded" : ""}`} data-row={pin.row} cx={pin.at} cy={markTop(RULER.ownY) - 4} r={2.5} fill={color} stroke={blockRing(color)} />
        ) : (
          <g
            key={pin.row}
            className={`pgv-ruler-pin${hot === pin.row ? " pgv-ruler-pin-hot" : ""}${off(pin.row) ? " pgv-ruler-faded" : ""}`}
            data-row={pin.row}
            onMouseEnter={() => onHot(pin.row)}
            onMouseLeave={() => onHot(null)}
          >
            <line x1={pin.x} y1={RULER.pinY + RULER.pinR} x2={pin.at} y2={markTop(RULER.ownY)} stroke={blockRing(color)} />
            <circle cx={pin.x} cy={RULER.pinY} r={RULER.pinR} fill={color} stroke={blockRing(color)} />
            <text x={pin.x} y={RULER.pinY + 3.1} textAnchor="middle">
              {pin.n}
            </text>
            <title>{`Row ${pin.n}: where it is on screen lies here on its linear path`}</title>
          </g>
        ),
      )}
    </g>
  );
}

/** A line's words at its left: the name, then what the line spans. Cut
    where they do not fit; whole in `data-text` and in the hover. */
function Name({ line, top, name, label, title }: { line: "ref" | "own"; top: number; name: string; label: string; title: string }) {
  return (
    <div className="pgv-ruler-name" data-line={line} data-text={`${name} ${label}`} style={{ top: top - RULER.nameH / 2, left: RULER.nameLeft, width: RULER.nameWidth, height: RULER.nameH }} title={`${name} ${label}. ${title}`}>
      <b>{name}</b> {label}
    </div>
  );
}

/**
 * A lane's rulers. `name` is the haplotype's, `hot` the row whose label,
 * pin or mark is under the pointer.
 */
export function CopyRulers({ rulers, color, name, hot, onHot }: { rulers: LaneRulers; color: string; name: string; hot: number | null; onHot: (row: number | null) => void }) {
  return (
    <>
      {/* Behind each ruler's band, a glass panel, edge to edge (the user,
          2026-11-15: "make the bg of this part like a glass panel", "fill
          the gap on the left and right too"). First, so all the rest lies
          over it. */}
      {rulers.rulers.map((ruler) => (
        <div key={`panel ${ruler.contig}`} className="pgv-ruler-panel" style={{ top: ruler.top, left: 0, width: rulers.width, height: RULER_H }} aria-hidden="true" />
      ))}
      <svg className="pgv-rulers" width={rulers.width} height={rulers.height} aria-hidden="true">
        {rulers.rulers.map((ruler) => (
          <Ruler key={ruler.contig} ruler={ruler} color={color} hot={hot} onHot={onHot} />
        ))}
      </svg>
      {rulers.rulers.flatMap((ruler) => [
        <Name
          key={`ref ${ruler.contig}`}
          line="ref"
          top={ruler.top + RULER.refY}
          name={ruler.ref.name}
          label={ruler.ref.label}
          title="The reference at the scale of the line below, centred on the view. Blue: the view."
        />,
        <Name
          key={`own ${ruler.contig}`}
          line="own"
          top={ruler.top + RULER.ownY}
          name={name}
          label={ruler.own.label}
          title="The haplotype's linear path: its own sequence along its contig, from the lowest to the highest coordinate on screen. Blue: where each row is on screen."
        />,
      ])}
    </>
  );
}
