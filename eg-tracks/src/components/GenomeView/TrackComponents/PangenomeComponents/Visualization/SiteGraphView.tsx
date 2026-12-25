import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { drawSiteGraph, prepSiteGraph, siteHapColor, siteHapReads } from "./siteGraph";
import type { SiteGraphData } from "./siteGraph";

/* ══════════════════════════════════════════════════════════════════════
   The card of a multiallelic or nested site (PLAN-site-click.md in
   eg3/claude-memory, section 3; the mock-up it was drawn in first is
   diagrams/site-card-mockup).

   A row of options, then the site drawn as a graph, each node once
   (siteGraph.ts):
   - a tag for the reference and for each haplotype of the rows on screen:
     a click draws the connectors that haplotype takes in the row's colour
     (the user, 2026-12-23: "Use the color of the hap to trace the path
     through the node if they are selected"; 2026-12-24: in place of the
     grey connector, a strand a haplotype, and the reference selected like
     the others: "the ref path should have to be selected too to be
     shown"), pointing at a tag lights its whole path;
   - a finder for every other haplotype with a walk here: the field is
     always shown, the list opens under it ("the list area is closed until
     the user opens it to see but search bar is shown");
   - "Merge same paths": on, haplotypes that take the same connector share
     one strand; off, each has its own ("allow the user to compact the path
     that are the same nodes or hap are their own path drawing").
   A click on a node says how many haplotypes read it, its id and size; a
   click on a dotted stretch opens it; the drawing is dragged sideways.

   The drawing is one SVG string, set whole: the card it replaces made an
   element a base an allele and took 0.6 to 0.9 s to open on a 6,183 bp
   site.
   ══════════════════════════════════════════════════════════════════════ */

export interface SiteGraphCard {
  data: SiteGraphData;
  /** The widest the drawing is fitted to: wider, it scrolls. */
  maxWidth: number;
}

/** The room a site's drawing is fitted to: the card is at most 1,400 px
    wide and never wider than the window. */
export const siteGraphRoom = (): number => Math.max(240, Math.min(1400, (typeof window === "undefined" ? 1400 : window.innerWidth) - 24) - 36);

/** The switch as it was last left, for the next card of the visit. Off
    to begin with: each traced haplotype its own line (the user,
    2026-12-24). */
let mergeKept = false;

/** How far the pointer moves, held down on the drawing, before it drags it. */
const DRAG_FROM_PX = 4;

/** The nearest box, from the drawing's own out to the card's panel
    (KeptPanel.tsx) and no further, that scrolls that way and has more to
    show: the view behind the card is never dragged. */
function scrollerOf(from: HTMLElement, axis: "x" | "y"): HTMLElement | null {
  const last = from.closest<HTMLElement>(".pgv-kept-panel") ?? from;
  for (let el: HTMLElement | null = from; el; el = el === last ? null : el.parentElement) {
    const more = axis === "x" ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;
    if (!more) continue;
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(axis === "x" ? style.overflowX : style.overflowY)) return el;
  }
  return null;
}

export function SiteGraph({ data, maxWidth }: SiteGraphCard) {
  const P = useMemo(() => prepSiteGraph(data), [data]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [picked, setPicked] = useState<string[]>([]);
  const [opened, setOpened] = useState<number[][]>([]);
  const [node, setNode] = useState<string | null>(null);
  const [merge, setMerge] = useState(mergeKept);
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [at, setAt] = useState(-1);
  /* The haplotype whose whole path is lit, and what lit it: the pointer
     and the keyboard each put out only their own light. */
  const [lit, setLit] = useState<{ name: string; by: "pointer" | "focus" } | null>(null);

  const order = useMemo(() => [data.refName, ...data.inView, ...picked].filter((name) => selected.has(name)), [data, picked, selected]);
  const lightable = useMemo(() => [...new Set([data.refName, ...data.inView, ...picked])], [data, picked]);
  const drawing = useMemo(() => drawSiteGraph(data, { selected: order, lightable, opened, node, merge }, maxWidth), [data, order, lightable, opened, node, merge, maxWidth]);

  /* The lit path: ready in the drawing for every tag, shown by a class. */
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const svg = scroll.current?.querySelector("svg");
    if (!svg) return;
    let found = false;
    for (const g of svg.querySelectorAll<SVGGElement>(".lit")) {
      const on = !!lit && g.dataset.lit === lit.name;
      g.classList.toggle("on", on);
      found ||= on;
    }
    svg.classList.toggle("dim", found);
  }, [drawing.svg, lit]);

  const toggle = (name: string) =>
    setSelected((was) => {
      const now = new Set(was);
      if (!now.delete(name)) now.add(name);
      return now;
    });
  const unpick = (name: string) => {
    setPicked((was) => was.filter((one) => one !== name));
    setSelected((was) => {
      if (!was.has(name)) return was;
      const now = new Set(was);
      now.delete(name);
      return now;
    });
  };
  /* From the finder: a row on screen is traced or not; another haplotype
     gets a tag, traced, or loses it. */
  const pick = (name: string) => {
    if (data.inView.includes(name)) return toggle(name);
    if (picked.includes(name)) return unpick(name);
    setPicked((was) => [...was, name]);
    if (data.hapReads[name]) setSelected((was) => new Set(was).add(name));
  };

  /* The finder's list: samples whose name holds what was typed, or the
     haplotype typed in full. */
  const q = query.trim().toLowerCase();
  const rows = useMemo(() => (listOpen ? P.samples.filter(({ sample, haps }) => !q || sample.toLowerCase().includes(q) || haps.some((h) => h.name.toLowerCase() === q)) : []), [P, q, listOpen]);
  const flat = rows.flatMap((row) => row.haps);
  const total = useMemo(() => P.samples.reduce((n, row) => n + row.haps.length, 0), [P]);
  const list = useRef<HTMLDivElement>(null);
  const finder = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  /* Under the field, from its left edge unless that runs past the card. */
  useLayoutEffect(() => {
    if (!listOpen || !list.current || !finder.current || !root.current) return;
    const fits = finder.current.getBoundingClientRect().left + list.current.offsetWidth <= root.current.getBoundingClientRect().right - 6;
    list.current.style.left = fits ? "0" : "auto";
    list.current.style.right = fits ? "auto" : "0";
  }, [listOpen]);
  useEffect(() => {
    list.current?.querySelector(".pgv-sg-pill.lit")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!listOpen) {
        setListOpen(true);
        setAt(0);
        return;
      }
      setAt((was) => Math.max(0, Math.min(flat.length - 1, was + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (event.key === "Enter") {
      const one = flat[at] ?? flat[0];
      if (listOpen && one) {
        event.preventDefault();
        pick(one.name);
      }
    } else if (event.key === "Escape" && listOpen) {
      /* The list closes; the card, which also closes on Escape
         (KeptPanel.tsx, on the document), stays. */
      event.preventDefault();
      event.nativeEvent.stopPropagation();
      setListOpen(false);
    }
  };

  /* The drawing is dragged with the mouse (the user, 2026-12-24: "the
     node/bp area can you make it draggable"), where it is larger than what
     shows of it: sideways in its own box, and whichever way the panel the
     card is in scrolls. A press that moves under DRAG_FROM_PX is a click
     as before; the click that ends a drag does nothing. */
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; across: HTMLElement | null; down: HTMLElement | null; left: number; top: number } | null>(null);
  const dragged = useRef(false);
  const markWide = () => {
    const el = scroll.current;
    if (el) el.classList.toggle("wide", !!scrollerOf(el, "x") || !!scrollerOf(el, "y"));
  };
  useLayoutEffect(markWide, [drawing.svg, maxWidth]);
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    const el = event.currentTarget;
    if (event.button !== 0 || event.pointerType === "touch") return;
    const across = scrollerOf(el, "x");
    const down = scrollerOf(el, "y");
    if (!across && !down) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, across, down, left: across?.scrollLeft ?? 0, top: down?.scrollTop ?? 0 };
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const el = event.currentTarget;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.moved) {
      if (Math.abs(dx) < DRAG_FROM_PX && Math.abs(dy) < DRAG_FROM_PX) return;
      d.moved = true;
      dragged.current = true;
      el.setPointerCapture(d.id);
      el.classList.add("dragging");
    }
    if (d.across) d.across.scrollLeft = d.left - dx;
    if (d.down) d.down.scrollTop = d.top - dy;
  };
  const onDragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    const el = event.currentTarget;
    el.classList.remove("dragging");
    if (el.hasPointerCapture(d.id)) el.releasePointerCapture(d.id);
  };

  /* A click anywhere in the card: on a node, its note; on a dotted
     stretch, it opens; on its bracket, it folds again; elsewhere the note
     and the finder's list close. */
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    const target = event.target as Element;
    const hit = target.closest<SVGGElement>("g.node[data-node]");
    if (hit) {
      const key = hit.dataset.node ?? null;
      setNode((was) => (was === key ? null : key));
      return;
    }
    const fold = target.closest<SVGElement>("[data-fold]");
    const refold = target.closest<SVGElement>("[data-refold]");
    if (fold) {
      const ks = drawing.folds[fold.dataset.fold ?? ""];
      if (ks?.length) setOpened((was) => [...was, ks]);
      return;
    }
    if (refold) {
      const index = Number(refold.dataset.refold);
      setOpened((was) => was.filter((_, i) => i !== index));
      return;
    }
    if (node) setNode(null);
    if (listOpen && !target.closest(".pgv-sg-finder")) setListOpen(false);
  };

  const pointAt = (event: MouseEvent<HTMLDivElement>) => {
    const tag = (event.target as Element).closest<HTMLElement>(".pgv-sg-tag[data-name]");
    const name = tag?.dataset.name;
    /* Between two tags the light stays, so moving along the row does not
       flicker. */
    if (name && (lit?.by !== "pointer" || lit.name !== name)) setLit({ name, by: "pointer" });
  };

  const tag = (name: string, isPicked: boolean) => {
    const reads = siteHapReads(data, name);
    const style = { "--c": siteHapColor(data, name) } as CSSProperties;
    const x = isPicked ? (
      <button
        type="button"
        className="pgv-sg-x"
        aria-label={`Remove ${name}`}
        onClick={(event) => {
          event.stopPropagation();
          unpick(name);
        }}
      >
        ×
      </button>
    ) : null;
    if (!reads) {
      return (
        <span key={name} className="pgv-sg-tag none" style={style} title={`No allele of ${name} was counted at this site: its walk does not read both ends`}>
          <i />
          {name}
          <small>no allele here</small>
          {x}
        </span>
      );
    }
    const on = selected.has(name);
    return (
      <span
        key={name}
        className={`pgv-sg-tag${on ? " on" : ""}`}
        style={style}
        title={name === data.refName ? "The reference" : undefined}
        role="button"
        tabIndex={0}
        aria-pressed={on}
        data-name={name}
        onClick={() => toggle(name)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          toggle(name);
        }}
        onFocus={(event) => {
          if (event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) setLit({ name, by: "focus" });
        }}
        onBlur={() => setLit((was) => (was?.by === "focus" && was.name === name ? null : was))}
      >
        <i />
        {name}
        {reads.length > 1 && <small>{reads.length} walks</small>}
        {x}
      </span>
    );
  };

  let index = 0;
  return (
    <div ref={root} className="pgv-sg" onClick={onClick}>
      <div className="pgv-sg-opts">
        <div className="pgv-sg-tags" onMouseMove={pointAt} onMouseLeave={() => setLit((was) => (was?.by === "pointer" ? null : was))}>
          {tag(data.refName, false)}
          {data.inView.filter((name) => name !== data.refName).map((name) => tag(name, false))}
          {picked.length > 0 && <span className="pgv-sg-sep" />}
          {picked.map((name) => tag(name, true))}
        </div>
        <div ref={finder} className="pgv-sg-finder">
          <span className="pgv-sg-find">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M16.5 16.5L21 21" />
            </svg>
            <input
              type="search"
              placeholder="Find a haplotype"
              autoComplete="off"
              spellCheck={false}
              aria-label="Find a haplotype"
              role="combobox"
              aria-expanded={listOpen}
              value={query}
              onChange={(event) => {
                const value = event.target.value;
                setQuery(value);
                if (value) setListOpen(true);
                setAt(value ? 0 : -1);
              }}
              onKeyDown={onFindKey}
            />
            <button
              type="button"
              aria-expanded={listOpen}
              title="Every haplotype with a walk through this site"
              onClick={() => {
                setListOpen((was) => !was);
                setAt(-1);
              }}
            >
              All {total.toLocaleString("en-US")} ▾
            </button>
          </span>
          {listOpen && (
            <div ref={list} className="pgv-sg-list" role="listbox">
              {rows.length === 0 && <div className="pgv-sg-lnone">No haplotype matches “{query}”.</div>}
              {rows.map(({ sample, haps }) => (
                <div key={sample} className="pgv-sg-lrow">
                  <b>{sample}</b>
                  {haps.map(({ name, hap }) => {
                    const reads = data.hapReads[name];
                    const on = selected.has(name) || (!reads && picked.includes(name));
                    const here = index++ === at;
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`pgv-sg-pill${on ? " on" : ""}${reads ? "" : " none"}${here ? " lit" : ""}`}
                        style={{ "--c": siteHapColor(data, name) } as CSSProperties}
                        title={reads ? name : `${name}: no allele counted here`}
                        role="option"
                        aria-selected={on}
                        onClick={() => pick(name)}
                      >
                        #{hap}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="pgv-sg-merge"
          aria-pressed={merge}
          title="On: haplotypes that take the same connector share one strand. Off: each haplotype has its own strand."
          onClick={() => {
            mergeKept = !merge;
            setMerge(!merge);
          }}
        >
          <i />
          Merge same paths
        </button>
      </div>
      <div ref={scroll} className="pgv-sg-scroll" onPointerEnter={markWide} onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd} dangerouslySetInnerHTML={{ __html: drawing.svg }} />
    </div>
  );
}
