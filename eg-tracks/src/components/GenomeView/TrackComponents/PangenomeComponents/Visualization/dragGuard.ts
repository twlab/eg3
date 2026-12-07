/* ══════════════════════════════════════════════════════════════════════════
   A pan is not a click, and not a question.

   The user, 2026-12-06: "When i am dragging and let go, that counts as a
   click and opens up whatever i land on stop that behavior and for hover
   too". The browser sends a click after a press and a release on the same
   element, however far the pointer went between them, and a row's canvas
   is as wide as the band; and once the pan has moved the drawing under a
   pointer at rest, the browser says the pointer moved, which opened a
   hover card on whatever had come under it.

   So: a press that travels more than DRAG_PX is a drag. The click that
   follows its release is not a pick (`clickWasDrag`), and nothing is
   hovered until the pointer leaves the place of the release
   (`hoverHeld`). One listener on the window for the whole view.
   ══════════════════════════════════════════════════════════════════════════ */

/** A press that moves further than this, in pixels, is a drag. */
export const DRAG_PX = 4;

let down: { x: number; y: number } | null = null;
let dragged = false;
let rest: { x: number; y: number } | null = null;
let listening = false;
let presses = 0;
const pressed = new Set<() => void>();

const far = (a: { x: number; y: number }, x: number, y: number) => Math.hypot(x - a.x, y - a.y) > DRAG_PX;

function listen(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const opts = { capture: true, passive: true } as const;
  window.addEventListener(
    "pointerdown",
    (event) => {
      presses += 1;
      pressed.forEach((listener) => listener());
      down = { x: event.clientX, y: event.clientY };
      dragged = false;
      rest = null;
    },
    opts,
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      if (down && !dragged && far(down, event.clientX, event.clientY)) dragged = true;
    },
    opts,
  );
  const up = (event: PointerEvent) => {
    if (down && dragged) rest = { x: event.clientX, y: event.clientY };
    down = null;
  };
  window.addEventListener("pointerup", up, opts);
  window.addEventListener("pointercancel", up, opts);
}
listen();

/** Told at every press, anywhere: a view takes its hover card and outline
    down. The pan keeps a press's moves to itself (no mouse move reaches a
    row while the button is held), so the card that was up before the
    press stayed up through the drag and after it. Returns the undo. */
export function onPress(listener: () => void): () => void {
  pressed.add(listener);
  return () => {
    pressed.delete(listener);
  };
}

/** Which press of the pointer this is, counted up at each one before any
    other listener hears it. A kept card closes on a press outside it
    (KeptPanel.tsx) and the click of that same press then asks to open one:
    a view that notes the press its card closed on can tell the two are
    one click, and leave the card closed where the click is on what the
    card was about (the user, 2026-12-06: "clicking the same area make the
    popup close"). */
export const pressId = (): number => presses;

/** In a click's handler: the press it ends was a drag, so it picks nothing. */
export const clickWasDrag = (): boolean => dragged;

/** In a move's handler: a button is held, or a drag was let go here and
    the pointer has not left the place since. */
export function hoverHeld(event: { buttons: number; clientX: number; clientY: number }): boolean {
  if (event.buttons !== 0) return true;
  return heldAt(event.clientX, event.clientY);
}

/** The same, where only the place is known. */
export function heldAt(x: number, y: number): boolean {
  if (down) return true;
  if (!rest) return false;
  if (!far(rest, x, y)) return true;
  rest = null;
  return false;
}
