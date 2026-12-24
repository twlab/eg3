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

/** Where a card's box goes for the pointer at (x, y): the hover card's
    place, and the kept card's. */
export function placeCard(x: number, y: number, box: CardSize, windowWidth: number, windowHeight: number): CardPlace {
  let left = x + CARD_GAP;
  if (left + box.width > windowWidth - CARD_EDGE) left = Math.max(CARD_EDGE, x - CARD_GAP - box.width);
  const { side, top } = slideTop(y, box.height, windowHeight, CARD_GAP, CARD_EDGE);
  return { left, top, side };
}
