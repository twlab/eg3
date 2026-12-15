import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

/* ══════════════════════════════════════════════════════════════════════════
   A card that hangs from its button: the how-to, the selected haplotypes,
   the row order.

   It is a child of its section, outside the part that folds, so the fold
   does not clip it; the section is the box it is placed in. Its place is
   measured from the button when it opens and when the section changes
   size: under the button, their right edges in line (or their left), the
   caret under the button's middle.

   It closes on its own close button, on a press anywhere outside it, and on
   Esc. A press outside only closes the card: the click it ends in is taken,
   so what lies under the pointer is not also pressed. The mockup did this
   with a clear cover 3,000 px past the section each way; that needs the
   page to clip what overflows it, which cut a card hanging past a short
   page's end. So the card listens to the document, and nothing overflows.
   ══════════════════════════════════════════════════════════════════════════ */

export default function HangCard({
  anchor,
  onClose,
  id,
  labelledBy,
  className = "",
  align = "right",
  children,
}: {
  /** The button the card hangs from. */
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  id: string;
  /** The id of the card's title. */
  labelledBy: string;
  className?: string;
  /** Which edges are in line: the card's and the button's right, or left. */
  align?: "right" | "left";
  children: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);

  useLayoutEffect(() => {
    const host = card.current?.offsetParent as HTMLElement | null;
    const button = anchor.current;
    if (!host || !button) return;
    const measure = () => {
      const box = host.getBoundingClientRect();
      const from = button.getBoundingClientRect();
      /* An absolute box is placed from its host's padding edge. */
      const top = from.bottom - (box.top + host.clientTop);
      const left = from.left - (box.left + host.clientLeft);
      const right = box.left + host.clientLeft + host.clientWidth - from.right;
      setPlace({
        top,
        ...(align === "right" ? { right } : { left }),
        ["--pgh-caret" as string]: `${Math.max(8, from.width / 2 - 5)}px`,
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [anchor, align]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
      anchor.current?.focus();
    };
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node;
      /* The button closes its own card. */
      if (card.current?.contains(target) || anchor.current?.contains(target)) return;
      /* The click this press ends in, taken before the page sees it; given
         up once the press is over, whether or not it was a click. */
      const take = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      const over = () => window.setTimeout(() => document.removeEventListener("click", take, true), 0);
      document.addEventListener("click", take, { capture: true, once: true });
      document.addEventListener("pointerup", over, { capture: true, once: true });
      document.addEventListener("pointercancel", over, { capture: true, once: true });
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, [onClose, anchor]);

  return (
    <div
      ref={card}
      id={id}
      className={`pgh-hang ${className}`}
      role="dialog"
      aria-labelledby={labelledBy}
      /* Not shown until it is placed: it would be seen to jump. */
      style={place ?? { visibility: "hidden" }}
    >
      {children}
    </div>
  );
}
