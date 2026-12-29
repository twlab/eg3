import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { cardBox, cardPlaceAt } from "./cardPlace";
import { cardSlot, useCardSize } from "./cardSize";
import { SiteDrawing } from "./siteDrawing";
import type { SiteDrawingData } from "./siteDrawing";
import { SiteGraph } from "./SiteGraphView";
import type { SiteGraphCard } from "./SiteGraphView";
import { ReverseAlign } from "./ReverseAlignCard";
import type { ReverseAlignProps } from "./ReverseAlignCard";
import { PairAlign, pairCardWidth } from "./PairAlignView";
import type { PairCard } from "./PairAlignView";

/* ══════════════════════════════════════════════════════════════════════════
   The cards of the linear view: what a hover shows and a click keeps.

   A card is a title, the bases round the pointer when there are any (the
   reference's over the haplotype's: PairAlignView.tsx), some lines, a button when the card has something to do, and headed lists of
   items that open on a click. The hover card follows the pointer and is
   drawn again only when what it is about changes; the kept card
   (KeptPanel) stays where it was clicked. Only there can the button be
   pressed, so only there is it shown.
   ══════════════════════════════════════════════════════════════════════════ */

/** One item of a card's list: its line, and what opening it says. */
export interface CardItem {
  key: string;
  line: ReactNode;
  details: ReactNode[];
  /** Told when the pointer is on the entry and when it leaves. */
  onPoint?: (on: boolean) => void;
}

/** What a card says, apart from where it is. */
export interface CardContent {
  title: string;
  /** A short card: the hover card as tall as its lines, never taller than
      the kept size (2026-12-04: a pass-end mark's four lines, and a blank
      stretch's seven, stood in a box of 460 x 300). */
  fit?: boolean;
  /** The bases round the pointer: the reference's row over the
      haplotype's, one row each (pairAlign.ts), under the title. */
  pair?: PairCard;
  lines: ReactNode[];
  /** Lines the kept card alone shows, under `lines`. The hover card of a
      base, an insertion, a deletion or a bin with the bases round the
      pointer is its title and those bases (the user, 2026-12-27: "in the
      popup card, remove the the info under allele comparison"); what the
      lines said is on the card a click keeps. */
  more?: ReactNode[];
  /** The lists are the kept card's alone: only there can one be opened. */
  groupsKept?: boolean;
  /** What the card can do, as a button under its lines: "Zoom in here",
      on a zoomed-out bar's bin. On the kept card only. */
  action?: { label: string; run: () => void };
  /** Headed lists, each opening on a click. `empty`: what to say when the
      list has none. `more`: what to say under it of the items it leaves
      out. */
  groups: Array<{ head: string; items: CardItem[]; empty?: string; more?: string }>;
  /** A nested site's readings drawn as rows (siteDrawing.tsx), under the
      lines. */
  drawing?: SiteDrawingData;
  /** A block's alignment: the reference forward and the stretch read on
      the other strand flipped under it (ReverseAlignCard.tsx), under the lines. */
  alignment?: Omit<ReverseAlignProps, "kept">;
  /** A multiallelic or nested site drawn as a graph, each node once, under
      its row of options (SiteGraphView.tsx). */
  graph?: SiteGraphCard;
  /** A drawing's width, in pixels, and for a site's graph its height. Read
      for an alignment and a graph only: see cardFloor. */
  width?: number;
  height?: number;
}

/** The width a card is at least drawn at, whatever the size kept
    (cardPlace.ts): a reverse-strand alignment's, which is drawn at one
    width and neither wraps nor, in the hover card, scrolls; a site's
    graph's, which is fitted to the window before the card opens; and the
    two rows of bases round the pointer, which do not wrap. */
export const cardFloor = (card: CardContent): number | undefined => (card.alignment || card.graph ? card.width : card.pair ? pairCardWidth(card.pair.data.ref.length) : undefined);
/** The height a card is at least drawn at: a site's graph's, with its row
    of options. */
export const cardFloorHeight = (card: CardContent): number | undefined => (card.graph ? card.height : undefined);

export function CardBody({
  card,
  openItems,
  onToggle,
  kept = false,
}: {
  card: CardContent;
  openItems?: ReadonlySet<string>;
  onToggle?: (key: string) => void;
  /** The card a click kept, the only one with the card's button: the
      hover card lets clicks through to the drawing, so a button on it
      could never be pressed. */
  kept?: boolean;
}) {
  return (
    <>
      {/* A site's card has no words above its drawing (siteDrawing.tsx). */}
      {/* One line over the bases, cut with "…" if it is longer: such
          cards are all one height (PairAlignView.tsx). */}
      {card.title && <div className={card.pair ? "pgv-tooltip-title pgv-title-line" : "pgv-tooltip-title"}>{card.title}</div>}
      {card.pair && <PairAlign {...card.pair} />}
      {card.lines.map((line, index) => (
        <div key={index} className="pgv-section-line">
          {line}
        </div>
      ))}
      {kept &&
        card.more?.map((line, index) => (
          <div key={`more-${index}`} className="pgv-section-line">
            {line}
          </div>
        ))}
      {card.drawing && <SiteDrawing data={card.drawing} kept={kept} />}
      {card.graph && <SiteGraph key={card.graph.data.key} {...card.graph} />}
      {card.alignment && <ReverseAlign {...card.alignment} kept={kept} />}
      {kept && card.action && (
        <button type="button" className="pgv-card-action" onClick={card.action.run}>
          {card.action.label}
        </button>
      )}
      {(kept || !card.groupsKept ? card.groups : []).map((group) => (
        <div key={group.head}>
          <div className="pgv-section-head">{group.head}</div>
          {group.items.length === 0 ? (
            <div className="pgv-section-line">{group.empty ?? "none"}</div>
          ) : (
            <div className="pgv-section-list">
              {group.items.map((item) => {
                const key = `${group.head}:${item.key}`;
                const open = openItems?.has(key) ?? false;
                return (
                  <div key={key}>
                    {/* Text, not a button, so it can be selected like the
                        rest of the card: a click opens it, a drag that
                        highlights some of it does not. */}
                    <div
                      role="button"
                      tabIndex={0}
                      className="pgv-section-node pgv-section-item"
                      aria-expanded={open}
                      onClick={() => {
                        if (window.getSelection()?.toString()) return;
                        onToggle?.(key);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        onToggle?.(key);
                      }}
                      onMouseEnter={item.onPoint ? () => item.onPoint?.(true) : undefined}
                      onMouseLeave={item.onPoint ? () => item.onPoint?.(false) : undefined}
                    >
                      <span className="pgv-section-caret">{open ? "▾" : "▸"}</span>
                      {item.line}
                    </div>
                    {open &&
                      item.details.map((line, index) => (
                        <div key={index} className="pgv-section-detail">
                          {line}
                        </div>
                      ))}
                  </div>
                );
              })}
            </div>
          )}
          {group.more && <div className="pgv-section-line pgv-section-more">{group.more}</div>}
        </div>
      ))}
    </>
  );
}

export interface HoverCardHandle {
  /** Shows the card for `key` at the pointer, building it only when the
      key is not the one already shown. */
  show: (key: string, build: () => CardContent | null, x: number, y: number) => void;
  hide: () => void;
}

/**
 * The card a hover shows: what a click would keep, following the pointer.
 *
 * A component of its own holding its own state, so a hover renders this
 * and nothing else - the drawing it sits beside is thousands of elements,
 * and a hover is a hundred events long. It is moved by writing to its
 * style, and drawn again only when what it is about changes.
 *
 * Its box is one size for every card (cardPlace.ts): what does not fit is
 * cut, and a click keeps the card where it is, in a panel that scrolls.
 */
export const HoverCard = forwardRef<HoverCardHandle>(function HoverCard(_props, ref) {
  const [shown, setShown] = useState<{ key: string; card: CardContent } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const kept = useCardSize();
  /* The box of the card shown: known without measuring, so a move costs
     no layout. */
  const size = useRef({ width: 0, height: 0 });
  const boxOf = (card: CardContent) => cardBox(kept, cardFloor(card), window.innerWidth, window.innerHeight);
  /* At the cards' slot in the window (cardPlace.ts CARD_FIXED), or beside
     the pointer: where the kept card will open. */
  const place = () => {
    const element = box.current;
    if (!element) return;
    const { left, top } = cardPlaceAt(cardSlot(), at.current.x, at.current.y, size.current, window.innerWidth, window.innerHeight);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  };
  useImperativeHandle(
    ref,
    () => ({
      show(key, build, x, y) {
        at.current = { x, y };
        setShown((was) => {
          if (was?.key === key) return was;
          const card = build();
          return card ? { key, card } : null;
        });
        place();
      },
      hide() {
        setShown(null);
      },
    }),
    /* place reads only refs. */
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
    [],
  );
  useLayoutEffect(() => {
    if (!shown) return;
    const sized = boxOf(shown.card);
    /* A short card is placed by the height it takes. */
    size.current = shown.card.fit && box.current ? { width: sized.width, height: Math.min(sized.height, box.current.offsetHeight) } : sized;
    place();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [shown, kept]);
  if (!shown) return null;
  const sized = boxOf(shown.card);
  return createPortal(
    <div ref={box} className="pgv-section-card pgv-hover-card" style={shown.card.fit ? { width: sized.width, maxHeight: sized.height } : { width: sized.width, height: sized.height }}>
      <CardBody card={shown.card} />
    </div>,
    document.body,
  );
});

/** Whether a card is kept open anywhere on the page. Each of the graph's
    rows is a view of its own, and while any of them keeps a card, no
    row's hover says anything. */
export const cardKeptOpen = () =>
  typeof document !== "undefined" && !!document.querySelector(".pgv-floating-card");

/** A sequence for a card: all of it. A long one in a box of its own that
    scrolls, so the line it is part of stays a line. */
export const cardSequence = (sequence: string): ReactNode =>
  !sequence ? (
    "(no sequence)"
  ) : (
    <span className={sequence.length > 60 ? "pgv-card-seq pgv-card-seq-long" : "pgv-card-seq"}>
      {sequence}
    </span>
  );
