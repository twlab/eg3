/* ══════════════════════════════════════════════════════════════════════════
   Where a card goes in the window, and how big it is: the hover card, the
   card a click keeps (KeptPanel.tsx) and the tooltip of the tube and
   variants views.

   ONE SIZE. Every card is drawn in a box of one size, whatever it holds:
   the size the user last dragged a kept card to (cardSize.ts keeps it in
   the browser), or the default. A card that sized itself to its words was
   placed differently for each thing under the pointer; and the card a
   click kept, measured apart, opened somewhere else than the hover card it
   took the place of. With one box, the kept card opens exactly where the
   hover card was. One exception: a card with a reverse-strand alignment is
   at least as wide as that drawing, which does not wrap or scroll in the
   hover card.

   THE SIDE. Below the pointer or above it by the pointer's height in the
   window and nothing else:
   - below, while the tallest a card is drawn (480 px) fits below the
     pointer, or below has at least the room above has;
   - above, everywhere else: low in the window.

   A card is beside the pointer, right of it, or left of it near the
   window's right edge. One too tall for the room on its side stays on its
   side and is slid back along the window's edge past the pointer's height:
   it is beside the pointer, so it does not cover it.
   ══════════════════════════════════════════════════════════════════════════ */

/* ONE PLACE (since 2026-12-28, to be tried; the user: "i am thinking of
   placing a fixed position for the popup hover/click ... default pos top
   left near the version corner ... like a sticky on always on screen ...
   implement it and i can test it"). With CARD_FIXED the hover card and the
   card a click keeps are drawn at one slot of the window, whatever is
   under the pointer and however the page is scrolled: the middle of the
   window's top edge (the user, 2026-12-28, after a day at the top left
   corner: "try top center for popup") until the user drags a kept card
   elsewhere, which moves the
   slot for every card from then on (cardSize.ts keeps it in the browser).
   Only a hover card that would lie under the pointer leaves the slot: it
   goes to the same height on the other side of the window, and beside the
   pointer by the rule above if it would be under it there too. A kept card
   never leaves it: it is taller than the hover card it takes the place
   of, so for a day it stepped aside where the hover card had not, and
   opened at the top right over a hover card at the top left (the user,
   2026-12-28: "why does clicking open top right but hover top left?").
   With CARD_FIXED false every card is beside the pointer again, as it
   was. */
export const CARD_FIXED = true;

export interface CardSlot {
  /** Null: in the middle of the window's width, whatever the card's. */
  left: number | null;
  top: number;
}

export type CardSide = "below" | "above";

export interface CardSize {
  width: number;
  height: number;
}

/** The box a card is drawn in until the user drags a kept card to another
    size. */
export const CARD_DEFAULT: CardSize = { width: 460, height: 300 };
/** The smallest a kept card can be dragged to. */
export const CARD_MIN: CardSize = { width: 260, height: 160 };
/** The largest size taken from the browser's store: past it the stored
    value is read as a mistake. */
const CARD_MAX: CardSize = { width: 4000, height: 4000 };

/** Between the pointer and a card, and a card and the window's edges. */
export const CARD_GAP = 14;
export const CARD_EDGE = 8;

/** The tallest card the side's rule counts with. */
export const CARD_TALLEST = 480;
/** The room the side's rule keeps between the pointer and the window's
    edge, besides the card: the gap and the edge. */
const SIDE_ROOM = CARD_GAP + CARD_EDGE;

/** The side a card opens on with the pointer at `y` in a window
    `windowHeight` tall. */
export function cardSide(y: number, windowHeight: number): CardSide {
  const tallest = Math.min(CARD_TALLEST, windowHeight - 2 * CARD_EDGE);
  return y <= Math.max(windowHeight / 2, windowHeight - tallest - SIDE_ROOM) ? "below" : "above";
}

export interface CardTop {
  side: CardSide;
  top: number;
}

/** A card beside the pointer: on its side, `gap` from the pointer's
    height; slid back along the window's edge when it is taller than the
    room there. Never cut. */
export function slideTop(y: number, height: number, windowHeight: number, gap: number, edge: number): CardTop {
  const side = cardSide(y, windowHeight);
  const top = side === "below" ? Math.max(edge, Math.min(y + gap, windowHeight - edge - height)) : Math.max(edge, y - gap - height);
  return { side, top };
}

/** The slot until the user moves it: the middle of the window's top
    edge. */
export const CARD_SLOT_DEFAULT: CardSlot = { left: null, top: CARD_EDGE };

/** The slot written in the browser's store, read back: the default for
    anything that is not a place in a window. */
export function parseCardSlot(text: string | null | undefined): CardSlot {
  if (!text) return CARD_SLOT_DEFAULT;
  try {
    const { left, top } = JSON.parse(text) ?? {};
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 20000;
    return ok(left) && ok(top) ? { left: Math.round(left), top: Math.round(top) } : CARD_SLOT_DEFAULT;
  } catch {
    return CARD_SLOT_DEFAULT;
  }
}

/** The size written in the browser's store, read back: the default for
    anything that is not two sizes a card can have. */
export function parseCardSize(text: string | null | undefined): CardSize {
  if (!text) return CARD_DEFAULT;
  try {
    const { width, height } = JSON.parse(text) ?? {};
    const ok = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
    if (!ok(width, CARD_MIN.width, CARD_MAX.width) || !ok(height, CARD_MIN.height, CARD_MAX.height)) return CARD_DEFAULT;
    return { width: Math.round(width), height: Math.round(height) };
  } catch {
    return CARD_DEFAULT;
  }
}

/** The box a card is drawn in: the size kept, no narrower than `floor`
    (a drawing's width), no lower than `floorHeight` (a site's graph with
    its options) and no larger than the window lets it be. */
export function cardBox(size: CardSize, floor: number | undefined, windowWidth: number, windowHeight: number, floorHeight?: number): CardSize {
  return {
    width: Math.max(0, Math.min(Math.max(size.width, floor ?? 0), windowWidth - 2 * CARD_EDGE)),
    height: Math.max(0, Math.min(Math.max(size.height, floorHeight ?? 0), windowHeight - 2 * CARD_EDGE)),
  };
}

export interface CardPlace {
  left: number;
  top: number;
  side: CardSide;
}

/** Where a card's box goes at the slot, with the pointer at (x, y): in
    the window whatever the slot kept, and with `aside` (the hover card)
    never under the pointer. */
export function slotPlace(slot: CardSlot, x: number, y: number, box: CardSize, windowWidth: number, windowHeight: number, aside = true): CardPlace {
  const inside = (at: number, size: number, room: number) => Math.max(CARD_EDGE, Math.min(at, room - CARD_EDGE - size));
  const top = inside(slot.top, box.height, windowHeight);
  const under = (left: number) => x >= left - CARD_GAP && x <= left + box.width + CARD_GAP && y >= top - CARD_GAP && y <= top + box.height + CARD_GAP;
  const left = inside(slot.left ?? Math.round((windowWidth - box.width) / 2), box.width, windowWidth);
  if (!aside || !under(left)) return { left, top, side: "below" };
  const across = inside(windowWidth - left - box.width, box.width, windowWidth);
  return under(across) ? placeCard(x, y, box, windowWidth, windowHeight) : { left: across, top, side: "below" };
}

/** Where a card's box goes for the pointer at (x, y): the hover card's
    place, and the kept card's. */
export function cardPlaceAt(slot: CardSlot, x: number, y: number, box: CardSize, windowWidth: number, windowHeight: number, aside = true): CardPlace {
  return CARD_FIXED ? slotPlace(slot, x, y, box, windowWidth, windowHeight, aside) : placeCard(x, y, box, windowWidth, windowHeight);
}

/** A card beside the pointer at (x, y): every card's place until
    2026-12-28, and a card's that would lie under the pointer at the slot. */
export function placeCard(x: number, y: number, box: CardSize, windowWidth: number, windowHeight: number): CardPlace {
  let left = x + CARD_GAP;
  if (left + box.width > windowWidth - CARD_EDGE) left = Math.max(CARD_EDGE, x - CARD_GAP - box.width);
  const { side, top } = slideTop(y, box.height, windowHeight, CARD_GAP, CARD_EDGE);
  return { left, top, side };
}
