import { useSyncExternalStore } from "react";
import { CARD_DEFAULT, CARD_SLOT_DEFAULT, parseCardSize, parseCardSlot } from "./cardPlace";
import type { CardSize, CardSlot } from "./cardPlace";

/* ══════════════════════════════════════════════════════════════════════════
   The size every card is drawn at (cardPlace.ts), kept in the browser.

   The user drags a kept card's corner (KeptPanel.tsx); the size it is left
   at is written to the browser's local storage, and is the size of every
   card from then on, the hover card's too, and after the page is loaded
   again. Nothing is written until a card is resized, so a browser that has
   never resized one follows the default, whatever it becomes.

   Local storage can be closed to the page (private windows, an embedding
   page's rules): then the size holds for the visit and is not kept.
   ══════════════════════════════════════════════════════════════════════════ */

export const CARD_SIZE_KEY = "eg3.pangenome.cardSize";

let current: CardSize | null = null;
const listeners = new Set<() => void>();

function load(): CardSize {
  try {
    return parseCardSize(window.localStorage.getItem(CARD_SIZE_KEY));
  } catch {
    return CARD_DEFAULT;
  }
}

/** The size cards are drawn at now. */
export function cardSize(): CardSize {
  if (!current) current = typeof window === "undefined" ? CARD_DEFAULT : load();
  return current;
}

/** Keeps a size the user chose, one dimension or both. */
export function saveCardSize(next: Partial<CardSize>) {
  const was = cardSize();
  const size = { width: Math.round(next.width ?? was.width), height: Math.round(next.height ?? was.height) };
  if (size.width === was.width && size.height === was.height) return;
  current = size;
  try {
    window.localStorage.setItem(CARD_SIZE_KEY, JSON.stringify(size));
  } catch {
    /* Kept for the visit only. */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/* The slot every card is drawn at (cardPlace.ts CARD_FIXED), kept the
   same way: the place the user last dragged a kept card to. */
/* ".2": a place dragged to while the default was the top left corner is
   not read, so the default of the top's middle is what is seen. */
export const CARD_SLOT_KEY = "eg3.pangenome.cardSlot.2";
let slot: CardSlot | null = null;

/** The slot cards are drawn at now. */
export function cardSlot(): CardSlot {
  if (!slot) {
    try {
      slot = typeof window === "undefined" ? CARD_SLOT_DEFAULT : parseCardSlot(window.localStorage.getItem(CARD_SLOT_KEY));
    } catch {
      slot = CARD_SLOT_DEFAULT;
    }
  }
  return slot;
}

/** Keeps the place the user dragged a kept card to. */
export function saveCardSlot(next: { left: number; top: number }) {
  slot = { left: Math.max(0, Math.round(next.left)), top: Math.max(0, Math.round(next.top)) };
  try {
    window.localStorage.setItem(CARD_SLOT_KEY, JSON.stringify(slot));
  } catch {
    /* Kept for the visit only. */
  }
}

/** The size, for a component drawn again when it changes. */
export const useCardSize = () => useSyncExternalStore(subscribe, cardSize, () => CARD_DEFAULT);
