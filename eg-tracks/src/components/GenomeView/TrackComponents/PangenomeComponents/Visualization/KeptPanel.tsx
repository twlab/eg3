import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import CardPanelContext from "../../../../../lib/CardPanelContext";
import { CARD_FIXED, CARD_MIN, cardBox, cardPlaceAt } from "./cardPlace";
import type { CardPlace, CardSize } from "./cardPlace";
import { cardSize, cardSlot, saveCardSize, saveCardSlot } from "./cardSize";

/* ══════════════════════════════════════════════════════════════════════════
   The card a click keeps, where the hover card was.

   On the page's body, fixed to the window, so the band it was clicked in -
   which clips whatever hangs past it - cannot cut it off. It is the hover
   card's box: the same size (cardSize.ts) at the same place (cardPlace.ts),
   so a click turns the hover card into this one without it moving.

   It is drawn in the app's own panel (CardPanelContext: eg-browser's
   ResizablePanel), which the user can drag by its bar, pin, and resize by
   its corner. The size it is left at is kept in the browser and is every
   card's size from then on. Only a dimension the user changed is kept: a
   card opened wider than the kept width for its drawing, or smaller for a
   small window, does not write that width back.

   It closes by its close button, by Escape, and by a press anywhere
   outside it. The panel has a pin: pinned, a press outside leaves it, it
   stays where the user put it, and a click on another place changes what
   it says.

   With no panel handed down it is a plain box of the same size and place,
   with a × for its close button and no pin.
   ══════════════════════════════════════════════════════════════════════════ */

interface Opened {
  /** Counts the places it opened at: a new place is a new panel, back at
      its own size and not dragged anywhere. */
  n: number;
  box: CardSize;
  place: CardPlace;
}

const openAt = (n: number, x: number, y: number, floor: number | undefined, floorHeight: number | undefined): Opened => {
  const box = cardBox(cardSize(), floor, window.innerWidth, window.innerHeight, floorHeight);
  /* At the slot, never aside: see cardPlace.ts. */
  return { n, box, place: cardPlaceAt(cardSlot(), x, y, box, window.innerWidth, window.innerHeight, false) };
};

export default function KeptPanel({
  x,
  y,
  floor,
  floorHeight,
  className,
  onClose,
  children,
}: {
  /** The pointer at the click, in window coordinates (clientX/Y). */
  x: number;
  y: number;
  /** A drawing's width the card is at least as wide as. */
  floor?: number;
  /** A drawing's height, with what is over it, the card is at least as
      tall as. */
  floorHeight?: number;
  /** Added to the card's body. */
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const Panel = useContext(CardPanelContext);
  const root = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const [opened, setOpened] = useState<Opened>(() => openAt(0, x, y, floor, floorHeight));

  /* A click somewhere else: there, unless the user pinned it here. */
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (pinned.current) return;
    setOpened((was) => openAt(was.n + 1, x, y, floor, floorHeight));
  }, [x, y, floor, floorHeight]);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    /* Heard on the way down, before anything under the pointer can keep
       the press to itself. */
    const onPress = (event: PointerEvent) => {
      if (pinned.current) return;
      if (root.current?.contains(event.target as Node)) return;
      close.current();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, []);

  /* Where the user drags it is the slot of every card from then on
     (cardPlace.ts CARD_FIXED). The app's panel moves itself and says
     nothing of it, so the card is measured when it opens and again at the
     end of a press that began on it: what it moved by is what the slot
     moves by. A card that only opened away from the slot, to keep clear
     of the pointer, moves nothing. */
  const openedAt = useRef<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const card = root.current?.firstElementChild ?? root.current;
    const rect = card?.getBoundingClientRect();
    openedAt.current = rect ? { left: rect.left, top: rect.top } : null;
  }, [opened]);
  const placed = useRef(opened.place);
  const moved = useRef<{ left: number; top: number } | null>(null);
  if (placed.current !== opened.place) moved.current = null;
  placed.current = opened.place;
  useEffect(() => {
    if (!CARD_FIXED) return;
    let pressed = false;
    const onDown = (event: PointerEvent) => {
      pressed = !!root.current?.contains(event.target as Node);
    };
    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      requestAnimationFrame(() => {
        const rect = (root.current?.firstElementChild ?? root.current)?.getBoundingClientRect();
        const was = openedAt.current;
        if (!rect || !was) return;
        /* From where it opened, however many drags ago. */
        const next = { left: Math.round(placed.current.left + rect.left - was.left), top: Math.round(placed.current.top + rect.top - was.top) };
        const last = moved.current ?? placed.current;
        if (Math.abs(next.left - last.left) < 2 && Math.abs(next.top - last.top) < 2) return;
        moved.current = next;
        saveCardSlot(next);
      });
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("mouseup", onUp, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("mouseup", onUp, true);
    };
  }, []);

  /* Only what the user changed: see the head of the file. */
  const onResize = (width: number, height: number) => {
    saveCardSize({
      ...(Math.round(width) !== Math.round(opened.box.width) ? { width } : {}),
      ...(Math.round(height) !== Math.round(opened.box.height) ? { height } : {}),
    });
  };

  /* Its presses and scrolls are its own. A portal's events still go up the
     component tree it was opened from, and there a press on the card
     reached eg3's pan (DragAcrossDiv's onPointerDown): the view panned
     under the card, and the press could not select the card's text. The
     pointer's release and moves are let through: the panel ends a drag and
     a resize by them, on the document. */
  const own = {
    onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
    onMouseDown: (event: React.MouseEvent) => event.stopPropagation(),
    onClick: (event: React.MouseEvent) => event.stopPropagation(),
    onWheel: (event: React.WheelEvent) => event.stopPropagation(),
  };

  if (!Panel) {
    return createPortal(
      <div
        ref={root}
        className={`pgv-section-card pgv-floating-card pgv-kept-plain${className ? ` ${className}` : ""}`}
        style={{ left: opened.place.left, top: opened.place.top, width: opened.box.width, height: opened.box.height }}
        {...own}
      >
        <button type="button" className="pgv-section-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        {children}
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div ref={root} className="pgv-kept-panel" data-side={opened.place.side} style={{ left: opened.place.left, top: opened.place.top }} {...own}>
      <Panel
        key={opened.n}
        width={opened.box.width}
        height={opened.box.height}
        minWidth={CARD_MIN.width}
        minHeight={CARD_MIN.height}
        onClose={onClose}
        onResize={onResize}
        onPinChange={(now) => {
          pinned.current = now;
        }}
      >
        <div className={`pgv-section-card pgv-floating-card pgv-kept-body${className ? ` ${className}` : ""}`}>{children}</div>
      </Panel>
    </div>,
    document.body,
  );
}
