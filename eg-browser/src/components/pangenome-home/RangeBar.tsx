import { useRef, useState } from "react";

import { barMarks, dragPlace, partForPress, snapToPieces, withCommas } from "./homeLogic";
import type { ContigRange, DragPart, Place } from "./homeLogic";

/* ══════════════════════════════════════════════════════════════════════════
   The range bar: one bar from the chromosome's start to its end as the
   graph has it, and the place between two triangle markers - blue at its
   start, green at its end - each with a line through the bar.

   Each piece of the chromosome the graph holds is a light segment of its
   own, over a thin line across the bar that shows in the gaps between them
   (the user, 2026-12-15: "in those area have an actual gap and a line").
   A piece is drawn 1 px short at both ends, so a gap shows 2 px at the
   least however far under a pixel it is; a contig the graph holds whole is
   one segment. While the range is measured the bar is one groove with its
   light moving.

   Each marker is drawn at its end's true place. A place is nearly always
   narrower than a pixel of the bar, so the two markers lie on top of each
   other: they may meet and overlap, never pass each other (the user,
   2026-12-15: "make it so the marker can overlap just not pass each other";
   until then they were held 14 px apart round the place's middle, so a
   start dragged onto the end pushed the end marker on). The window between
   them has no least width.

   The markers drag, and so does the window, which moves the place whole. A
   pixel of the bar is thousands of bases - 94,000 on chr17 - so a drag
   places roughly and typing places exactly. Where the markers overlap, a
   press on them takes the start or the end by its first movement: left the
   start, right the end (partForPress). With the keyboard the marker that
   has the focus moves a pixel's worth for an arrow key, ten with Shift.
   ══════════════════════════════════════════════════════════════════════════ */

const Triangle = () => (
  <svg width="10" height="9" viewBox="0 0 10 9" aria-hidden="true">
    <path d="M0.5 0.5H9.5L5 8.8Z" />
  </svg>
);

export default function RangeBar({
  range,
  place,
  onPlace,
}: {
  /** The contig's range; null or undefined while there is none to draw. */
  range: ContigRange | null | undefined;
  place: Place | null;
  /** The place a drag or an arrow key makes. */
  onPlace: (place: Place) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  /* A drag under way: the part pressed and the part held - not known yet
     where the markers overlap, until the pointer moves - how far apart the
     markers were drawn, where the pointer and the place were at the press,
     and the place it has made so far. */
  const held = useRef<{ pressed: DragPart; part: DragPart | null; gapPx: number; x: number; place: Place; barPx: number; last: Place } | null>(null);
  const [dragging, setDragging] = useState<DragPart | null>(null);

  if (!range) {
    return (
      <div className="pgh-rbar">
        <div className="pgh-rtrack pgh-measuring" aria-hidden="true" />
      </div>
    );
  }

  const marks = barMarks(place, range);
  /* Each marker at its true place; the window between them. */
  const startAt = `${marks.from}%`;
  const endAt = `${marks.to}%`;
  const windowWidth = `${Math.max(0, marks.to - marks.from)}%`;

  const handlers = (part: DragPart) => ({
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!place || !bar.current || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.focus();
      const barPx = bar.current.getBoundingClientRect().width;
      const gapPx = ((marks.to - marks.from) / 100) * barPx;
      held.current = {
        pressed: part,
        part: partForPress(part, gapPx, 0),
        gapPx,
        x: event.clientX,
        place,
        barPx,
        last: place,
      };
      setDragging(part);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = held.current;
      if (!drag) return;
      const dx = event.clientX - drag.x;
      if (!drag.part) {
        /* The markers overlap: the first movement says which end. The
           focus goes to it, for the arrow keys after. */
        drag.part = partForPress(drag.pressed, drag.gapPx, dx);
        if (!drag.part) return;
        bar.current?.querySelector<HTMLElement>(drag.part === "start" ? ".pgh-mark.pgh-start" : ".pgh-mark.pgh-end")?.focus();
      }
      /* By the pointer's travel since the press, from the place as it was
         then: the marker does not jump to the pointer. */
      const next = dragPlace(drag.place, drag.part, dx, drag.barPx, range);
      drag.last = next;
      onPlace(next);
    },
    onPointerUp: () => release(),
    onPointerCancel: () => release(),
  });
  const release = () => {
    const drag = held.current;
    if (!drag) return;
    held.current = null;
    setDragging(null);
    /* Pressed and let go where the markers overlap, with no movement: no
       end was taken, nothing changes. */
    if (!drag.part) return;
    /* Dropped between two pieces, an end goes to the nearest piece. */
    onPlace(snapToPieces(drag.last, drag.part, range));
  };

  const keys = (part: DragPart) => (event: React.KeyboardEvent) => {
    if (!place || !bar.current) return;
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const barPx = bar.current.getBoundingClientRect().width;
    onPlace(snapToPieces(dragPlace(place, part, step * (event.shiftKey ? 10 : 1), barPx, range), part, range));
  };

  return (
    <div className={`pgh-rbar${dragging ? " pgh-dragging" : ""}`} ref={bar}>
      <div className="pgh-rtrack" aria-hidden="true">
        {marks.pieces.map((piece, index) => (
          /* 1 px short at both ends: every gap at least 2 px. */
          <div key={index} className="pgh-rpiece" style={{ left: `calc(${piece.left}% + 1px)`, width: `max(1px, calc(${piece.width}% - 2px))` }} />
        ))}
      </div>
      {place && (
        <>
          <div
            className="pgh-rwin"
            title="Drag to move the place"
            style={{ left: startAt, width: windowWidth }}
            {...handlers("both")}
          />
          <div
            className="pgh-mark pgh-start"
            role="slider"
            tabIndex={0}
            aria-label="Start of the place"
            aria-valuemin={range.start}
            aria-valuemax={place.end - 1}
            aria-valuenow={place.start}
            aria-valuetext={withCommas(place.start)}
            style={{ left: startAt }}
            onKeyDown={keys("start")}
            {...handlers("start")}
          >
            <Triangle />
            <span className="pgh-grab" />
            <span className="pgh-grab pgh-low" />
          </div>
          <div
            className="pgh-mark pgh-end"
            role="slider"
            tabIndex={0}
            aria-label="End of the place"
            aria-valuemin={place.start + 1}
            aria-valuemax={range.end}
            aria-valuenow={place.end}
            aria-valuetext={withCommas(place.end)}
            style={{ left: endAt }}
            onKeyDown={keys("end")}
            {...handlers("end")}
          >
            <Triangle />
            <span className="pgh-grab" />
            <span className="pgh-grab pgh-low" />
          </div>
        </>
      )}
    </div>
  );
}
