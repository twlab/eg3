import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AeroDefs, AeroOutline, placeOutline } from "./AeroOutline";
import type { ReactNode } from "react";
import type { LinearModel } from "./linearModel";
import type { LinearAxis } from "./linearAxis";
import { backingSize, fitCanvas, useScreenSize } from "./canvasScreen";
import type { FittedCanvas } from "./canvasScreen";
import { CardBody, HoverCard, cardFloor, cardFloorHeight, cardKeptOpen, cardSequence } from "./Cards";
import type { CardContent, CardItem, HoverCardHandle } from "./Cards";
import KeptPanel from "./KeptPanel";
import { GRAPH_BAR_H, REF_STRIP_H } from "./laneLayout";
import SiteLines, { setSiteHot, setSiteKept } from "./SiteLinesLayer";
import { clickWasDrag, hoverHeld, onPress, pressId } from "./dragGuard";
import { sectionsOf, siteLinesOf } from "./siteLines";
import { siteShown, useVariantShow } from "./variantShow";
import type { SiteLine } from "./siteLines";
import { baseChecks } from "./baseChecks";
import { fillDashed, gapDash } from "./gapDash";
import { limitWords, readingOf, readingText, unitWords } from "./copyStretch";
import { siteCardOf } from "./siteCard";
import { pairCols, pairWindow } from "./pairAlign";

/** How far down the strip a site's two lines meet: the point of its "/\".
    No number is written over it (the user, 2026-12-06: "Remove the number
    above the nested and multi section"; the count of alleles stood there
    that morning). The site's card, on a click, lists its alleles. */
const STRIP_APEX = 4;
/** The least width of a site's stretch of the strip that takes the pointer. */
const STRIP_SITE_MIN_PX = 10;
import { reverseComplement } from "./alignment";
import { baseFill, letterWeight } from "./BarCanvas";
import {
  LINE_INK,
  NODES_FROM_PX_PER_BASE,
  REF_INK,
  refBarOf,
  refBases,
  refStepAt,
  refStepsIn,
  sectionBpAt,
} from "./refBarRule";
import type { RefBarDrawing } from "./refBarRule";

/* ══════════════════════════════════════════════════════════════════════════
   The ref bar: the reference's own row in the linear view, painted from
   refBarRule.ts's rule (PLAN-zoomed-out.md, section 7). One canvas the band's
   width, GRAPH_BAR_H tall, in the graph's own track row, under the strip
   where the sites' lines are joined and counted (siteLines.ts): the slate bar,
   the lines, the letters, in that order. A hover shows a card and a click
   keeps it: a node's at a pixel a base or more, the section's under it
   (the hover's bin, which the bar is drawn in since 2026-12-08), as the
   bars' cards go (LinearView.tsx).
   ══════════════════════════════════════════════════════════════════════════ */

/** A bin's card lists its nodes while there are this many or fewer. */
const LIST_NODES = 20;
const MONO_STACK = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const LETTER_INK = "#ffffff";
const LETTER_SAMPLE = "ACGTN";
const INK_PROBE_SIZE = 100;

interface RefBarProps {
  /** The band's whole model: the reference walk the bar is drawn from,
      and every lane, for which rows read a node. */
  model: LinearModel;
  axis: LinearAxis;
  /** Moves the view to [start, end) of the reference's contig: what a bin
      card's "Zoom in here" does. Without it the card has no such button. */
  onZoomTo?: (start: number, end: number, contig?: string) => void;
}

interface Box {
  x: number;
  width: number;
}

interface KeptCard extends CardContent {
  x: number;
  y: number;
  box: Box;
  /** What it is about: a second click there closes it. */
  key: string;
}

/** How many bases a pixel holds where they are narrower than one: what a
    card's bases highlight, as genomealign's round(basesPerPixel). */
const pointBases = (scale: number) => (scale > 0 && scale < 1 ? Math.max(1, Math.round(1 / scale)) : 1);
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const refCoord = (text: string) => <span className="pgv-coord-ref">{text}</span>;
const coordLabel = (text: string) => <span className="pgv-coord-label">{text}</span>;

/* The thin line through a gap, as the rows draw theirs (BarCanvas.tsx). */
const GAP_LINE_INK = "#111827";

/** The bar painted at the screen's pixels. */
function paintRefBar(fitted: FittedCanvas, drawing: RefBarDrawing, model: LinearModel, axis: LinearAxis, width: number) {
  const { ctx, pw, ph, sx, sy } = fitted;
  const X = (bp: number) => Math.round(axis.px(bp) * sx);
  ctx.clearRect(0, 0, pw, ph);
  const from = Math.max(0, X(drawing.origin));
  const to = Math.min(pw, X(drawing.end));
  if (to <= from) return;
  ctx.fillStyle = REF_INK;
  ctx.fillRect(from, 0, to - from, ph);

  /* The lines, a CSS pixel wide: each node break, or each section's edge
     zoomed out (refBarRule.ts). No shade of a node count since 2026-12-08. */
  ctx.fillStyle = LINE_INK;
  const lineW = Math.max(1, Math.round(sx));
  for (const at of drawing.lines) {
    const x = X(at);
    if (x < 0 || x >= pw) continue;
    ctx.fillRect(x, 0, lineW, ph);
  }

  /* With the gaps shown (gapAxis.ts): the reference has no bases in a gap,
     so its bar is blank there, with a thin line through, dashed as a
     row's is (gapDash.ts). */
  if (axis.gaps.length) {
    const thick = Math.max(1, Math.round(sy));
    const dash = gapDash(axis.scale) * sx;
    for (const gap of axis.gaps) {
      const a = Math.max(0, Math.round(axis.pxEnd(gap.ref) * sx));
      const b = Math.min(pw, Math.round(axis.px(gap.ref) * sx));
      if (b <= a) continue;
      ctx.clearRect(a, 0, b - a, ph);
      ctx.fillStyle = GAP_LINE_INK;
      fillDashed(ctx, a, b, Math.round(ph / 2 - thick / 2), thick, dash, Math.round(axis.pxEnd(gap.ref) * sx));
    }
  }

  /* The letters, each centred on its base, as the bars draw theirs. */
  if (!drawing.letters) return;
  const fontPx = Math.floor(drawing.letterSize * sy);
  if (fontPx < 1) return;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `${letterWeight(INK_PROBE_SIZE)} ${INK_PROBE_SIZE}px ${MONO_STACK}`;
  const probe = ctx.measureText(LETTER_SAMPLE);
  const above = (probe.actualBoundingBoxAscent / INK_PROBE_SIZE) * fontPx;
  const below = (probe.actualBoundingBoxDescent / INK_PROBE_SIZE) * fontPx;
  /* Bold from the size a row's written bases are (BarCanvas.tsx). */
  ctx.font = `${letterWeight(fontPx)} ${fontPx}px ${MONO_STACK}`;
  const advance = ctx.measureText(LETTER_SAMPLE).width / LETTER_SAMPLE.length;
  const baseline = Math.round(ph / 2 + (above - below) / 2);
  ctx.fillStyle = LETTER_INK;
  const first = Math.max(drawing.origin, Math.floor(axis.bpAt(0)));
  const last = Math.min(drawing.end, Math.ceil(axis.bpAt(width)));
  const steps = refStepsIn(model, first, last);
  if (!steps) return;
  for (let k = steps[0]; k < steps[1]; k++) {
    const start = model.origin + model.refOffset[k];
    const end = model.origin + model.refOffset[k + 1];
    const a = Math.max(start, first);
    const b = Math.min(end, last);
    if (b <= a) continue;
    const shown = refBases(model, a, b);
    for (let i = 0; i < shown.length; i++) {
      /* Each written base on its own base's colour, the ruler's, as a
         row's changed base is (BarCanvas.tsx baseFill; the user,
         2026-12-21: "change the bg color for the ref bar too"). */
      const cellFrom = Math.max(0, Math.round(axis.px(a + i) * sx));
      const cellTo = Math.min(pw, Math.round(axis.pxEnd(a + i + 1) * sx));
      if (cellTo > cellFrom) {
        ctx.fillStyle = baseFill(shown.charAt(i));
        ctx.fillRect(cellFrom, 0, cellTo - cellFrom, ph);
      }
      ctx.fillStyle = LETTER_INK;
      ctx.fillText(shown.charAt(i), Math.round(axis.px(a + i + 0.5) * sx - advance / 2), baseline);
    }
  }
  /* The node lines again, over the bases' colours. */
  ctx.fillStyle = LINE_INK;
  for (const at of drawing.lines) {
    const x = X(at);
    if (x >= 0 && x < pw) ctx.fillRect(x, 0, lineW, ph);
  }
}

function RefBar({ model, axis, onZoomTo }: RefBarProps) {
  const { px, width, scale } = axis;
  const height = GRAPH_BAR_H;
  const contig = model.contig;
  /* The strip above the bar: each site's two lines joined, and its count
     of alleles where there is room (siteLines.ts). */
  const show = useVariantShow();
  const siteLines = useMemo(
    () => siteLinesOf(sectionsOf((model.sites ?? []).filter((site) => siteShown(show, site.kind)), model.copies), axis.px, axis.pxEnd, scale, width),
    [model.sites, model.copies, axis, scale, width, show],
  );
  const referenceName = model.reference.sample;
  const where = (bp: number) => `${contig}:${bp.toLocaleString()}`;
  const span = (from: number, to: number) =>
    to - from > 1 ? `${contig}:${from.toLocaleString()}–${to.toLocaleString()}` : where(from);

  const drawing = useMemo(() => refBarOf(model, scale, height), [model, scale, height]);
  /* In development, what the row drew from, for the check harness. */
  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === "undefined") return;
    (window as unknown as { __pgvRefBar?: unknown }).__pgvRefBar = { drawing, scale, axis };
  }, [drawing, scale, axis]);

  /* ── The canvas ─────────────────────────────────────────────────────── */
  const ref = useRef<HTMLCanvasElement>(null);
  const nudge = useRef(0);
  const screen = useScreenSize(ref);
  const fitted = useRef<FittedCanvas | null>(null);
  const backing = backingSize(width, height, screen);
  const repaint = useCallback(() => {
    if (!fitted.current) return;
    paintRefBar(fitted.current, drawing, model, axis, width);
  }, [drawing, model, axis, width]);
  const painted = useRef<{ repaint: () => void; pw: number; ph: number } | null>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0) return;
    const ready = fitCanvas(canvas, width, height, screen, nudge);
    if (!ready) return;
    fitted.current = ready;
    const last = painted.current;
    if (last && last.repaint === repaint && last.pw === ready.pw && last.ph === ready.ph) return;
    repaint();
    painted.current = { repaint, pw: ready.pw, ph: ready.ph };
  }, [repaint, screen, width, height]);

  /* ── Cards ──────────────────────────────────────────────────────────── */
  const [card, setCard] = useState<KeptCard | null>(null);
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  useEffect(() => setOpenItems(new Set()), [card]);
  /* A site's card, or a copies stretch's, kept open from its roof: its
     lines stay lit in every drawing until it closes (SiteLinesLayer.tsx). */
  const keptOwner = useRef({}).current;
  const keptSite = card?.key.startsWith("site:") ? card.key.slice("site:".length) : null;
  useEffect(() => setSiteKept(keptOwner, keptSite), [keptOwner, keptSite]);
  useEffect(() => () => setSiteKept(keptOwner, null), [keptOwner]);
  /* A press outside the kept card closes it, unless it is pinned:
     KeptPanel.tsx. */
  const toggleItem = (key: string) =>
    setOpenItems((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const hoverCard = useRef<HoverCardHandle>(null);
  const hideHover = () => hoverCard.current?.hide();
  const hoverBoxRef = useRef<SVGGElement>(null);
  /* The outline runs the row's full height (AeroOutline.tsx). */
  const outline = (box: Box | null) => placeOutline(hoverBoxRef.current, box ? { x: box.x, y: 0, width: box.width, height } : null, 0);
  /* A press takes the hover card and its outline down: a pan may follow,
     and no move reaches the bar during one (dragGuard.ts). */
  useEffect(
    () =>
      onPress(() => {
        hoverCard.current?.hide();
        setSiteHot(null);
        placeOutline(hoverBoxRef.current, null, 0);
      }),
    [],
  );

  /* Which rows read each node, for the node card. */
  const lanesOf = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const lane of model.lanes) {
      if (lane.isReference) continue;
      const seen = new Set<string>();
      for (const row of lane.rows) {
        for (const step of row.steps) {
          if (seen.has(step.node)) continue;
          seen.add(step.node);
          const list = out.get(step.node);
          if (list) list.push(lane.label);
          else out.set(step.node, [lane.label]);
        }
      }
    }
    return out;
  }, [model]);
  const carriersLine = (id: string): string[] => {
    const count = model.carriers?.nodes[id];
    return model.carriers && count !== undefined
      ? [`in ${count.toLocaleString()} of ${model.carriers.total.toLocaleString()} haplotypes in the pangenome`]
      : [];
  };
  /** What a node links to on each side as drawn, among the fetched edges
      (as the bars' base card gives it). */
  const linkLines = (id: string, reverse: boolean): ReactNode[] => {
    const links = model.links.get(id);
    if (!links) return [];
    const left = reverse ? links.after : links.before;
    const right = reverse ? links.before : links.after;
    const show = (list: Array<{ id: string; reverse: boolean }>): ReactNode => {
      if (!list.length) return "none fetched";
      const named = list.slice(0, 8).map((n): ReactNode => {
        const strand = reverse ? !n.reverse : n.reverse;
        const len = model.lengths.get(n.id);
        const onRef = model.nodes.get(n.id)?.onReference;
        const elsewhere = onRef ? undefined : model.referenceAt[n.id];
        const count = model.carriers?.nodes[n.id];
        const notes = [
          ...(len !== undefined ? [`${len.toLocaleString()} bp`] : []),
          ...(onRef ? ["ref"] : elsewhere !== undefined ? [`ref at ${elsewhere.toLocaleString()}`] : []),
          ...(count !== undefined ? [`${count.toLocaleString()} hap`] : []),
        ];
        return (
          <span key={n.id}>
            {n.id}
            {strand ? "−" : "+"}
            {notes.length ? ` (${notes.join(", ")})` : ""}
          </span>
        );
      });
      const out: ReactNode[] = [];
      named.forEach((node, i) => {
        if (i) out.push(", ");
        out.push(node);
      });
      if (list.length > 8) out.push(` and ${list.length - 8} more`);
      return <>{out}</>;
    };
    return [<>before, to the left: {show(left)}</>, <>after, to the right: {show(right)}</>];
  };

  /** The reference's bases round a place, for a card: its row alone, the
      bases from `from` to before `to` highlighted (pairAlign.ts, with no
      haplotype's row). */
  const basesAt = (from: number, to: number) => pairWindow([], from, to, (a, b) => refBases(model, a, b), [model.origin, model.end], pairCols(to - from));
  /** A step of the reference walk as a card's "before" or "after": its
      id, strand and length. */
  const stepEntry = (k: number): ReactNode => {
    const step = model.refSteps[k];
    if (!step) return null;
    return (
      <span className="pgv-coord-ref">
        {step.id}
        {step.reverse ? "−" : "+"} · {(model.refOffset[k + 1] - model.refOffset[k]).toLocaleString()} bp
      </span>
    );
  };

  /** A node of the reference walk, step k, the pointer on its base `bp`.
      As a haplotype's base card is (LinearView.tsx describeBase; the user,
      2026-12-28: "Rework the ref walk popup for zoom in/mid"): the title
      names the node and its length, then the reference's bases round the
      pointer, the node's own stretch, and the nodes the reference walk
      reads before and after it. What the card said until then - what the
      node links to, its bases, the rows that read it, how many haplotypes
      do - is on the card a click keeps. */
  const describeNode = (k: number, bp: number): CardContent => {
    const step = model.refSteps[k];
    const start = model.origin + model.refOffset[k];
    const end = model.origin + model.refOffset[k + 1];
    const raw = model.graph.seq.get(step.id) ?? "";
    const shown = step.reverse ? reverseComplement(raw) : raw;
    const rows = lanesOf.get(step.id) ?? [];
    const rest: ReactNode[] = [
      `on the reference walk${step.reverse ? ", read on its reverse strand" : ""}`,
      ...linkLines(step.id, step.reverse),
      <>reads {cardSequence(shown)}</>,
      `in the rows shown: ${rows.length ? rows.join(", ") : "none"}`,
      ...carriersLine(step.id),
    ];
    const at = Math.min(end - 1, Math.max(start, Math.floor(bp)));
    const data = Number.isFinite(at) ? basesAt(at, at + 1) : null;
    if (!data)
      return {
        title: `node ${step.id}`,
        lines: [
          <>
            {coordLabel(`Reference (${referenceName})`)} {refCoord(span(start, end))} · {(end - start).toLocaleString()} bp
          </>,
          ...rest,
        ],
        groups: [],
      };
    return {
      title: `${referenceName} · node ${step.id} · ${(end - start).toLocaleString()} bp`,
      fit: true,
      pair: {
        data,
        single: true,
        refLine: (
          <>
            {coordLabel(`Reference (${referenceName})`)} {refCoord(where(at))}
          </>
        ),
        hapLine: (
          <>
            {coordLabel("Node")} {refCoord(span(start, end))}
            {step.reverse ? " · reverse strand" : ""}
          </>
        ),
        sides: { before: stepEntry(k - 1), after: stepEntry(k + 1) },
      },
      lines: [],
      more: rest,
      groups: [],
    };
  };

  /** A section [from, to) of the bar zoomed out, the hover's bin: the
      reference's nodes there. */
  const describeBin = (from: number, to: number, bp: number): CardContent => {
    const steps = refStepsIn(model, from, to);
    const first = steps ? steps[0] : 0;
    const last = steps ? steps[1] : 0;
    const nodes: Array<{ k: number; start: number; end: number }> = [];
    for (let k = first; k < last; k++) {
      nodes.push({ k, start: model.origin + model.refOffset[k], end: model.origin + model.refOffset[k + 1] });
    }
    const starting = nodes.filter((node) => node.start >= from).length;
    const longest = nodes.reduce<{ k: number; start: number; end: number } | null>(
      (best, node) => (!best || node.end - node.start > best.end - best.start ? node : best),
      null,
    );
    const items: CardItem[] =
      nodes.length <= LIST_NODES
        ? nodes.map((node) => {
            const step = model.refSteps[node.k];
            const raw = model.graph.seq.get(step.id) ?? "";
            return {
              key: step.id,
              line: (
                <>
                  node {step.id} · {(node.end - node.start).toLocaleString()} bp · {refCoord(span(node.start, node.end))}
                </>
              ),
              details: [<>reads {cardSequence(step.reverse ? reverseComplement(raw) : raw)}</>, ...carriersLine(step.id)],
            };
          })
        : [];
    const lines: ReactNode[] = [
      `${(to - from).toLocaleString()} bp of the reference in ${plural(nodes.length, "node")}, ${starting} of them starting here`,
      ...(longest ? [`the longest: node ${model.refSteps[longest.k].id}, ${(longest.end - longest.start).toLocaleString()} bp`] : []),
      ...(nodes.length > LIST_NODES ? [`${nodes.length.toLocaleString()} nodes: too many to list here (${LIST_NODES} at most)`] : []),
    ];
    const action = onZoomTo ? { label: "Zoom in here", run: () => onZoomTo(from, to, contig) } : undefined;
    const groups = nodes.length <= LIST_NODES ? [{ head: `Nodes (${nodes.length})`, items }] : [];
    /* While a pixel holds few enough bases, the reference's bases round
       the pointer's pixel, as a haplotype's bin card has them
       (LinearView.tsx describeBin): the title counts the nodes, the lines
       and the list are the kept card's. */
    const perPixel = pointBases(scale);
    const at = Math.min(model.end - 1, Math.max(model.origin, Math.floor(bp)));
    /* At every zoom since 2026-12-28 (to twenty-one bases a pixel until
       then): pairAlign.ts pairCols. */
    const data = Number.isFinite(at) ? basesAt(at, Math.min(model.end, at + perPixel)) : null;
    if (!data?.refMark) return { title: `${referenceName} · ${span(from, to)}`, lines, action, groups };
    const marked = data.refMark[1] - data.refMark[0] + 1;
    return {
      title: `${referenceName} · ${span(from, to)} · ${plural(nodes.length, "node")}`,
      fit: true,
      pair: {
        data,
        single: true,
        refLine: (
          <>
            {coordLabel(`Reference (${referenceName})`)} {refCoord(marked > 1 ? span(data.refMark[0], data.refMark[1] + 1) : where(data.refMark[0]))}
            {marked > 1 ? ` · ${marked.toLocaleString()} bp` : ""}
          </>
        ),
      },
      lines: [],
      more: lines,
      action,
      groupsKept: true,
      groups,
    };
  };

  /** What is under the pointer: a node, or the hover bin. */
  /* `key`: what the card is about, which a second click closes. `hover`:
     the hover card's, which follows the pointer base by base while the
     card shows the bases round it. */
  const targetAt = (at: number): { key: string; hover: string; build: () => CardContent; box: Box } | null => {
    /* In a gap the reference has no bases: nothing to point at. */
    if (axis.gapAt(at)) return null;
    const bp = axis.bpAt(at);
    if (scale >= NODES_FROM_PX_PER_BASE) {
      const k = refStepAt(model, Math.floor(bp));
      if (k < 0) return null;
      const start = model.origin + model.refOffset[k];
      const end = model.origin + model.refOffset[k + 1];
      const key = `node:${model.refSteps[k].id}`;
      return { key, hover: `${key}:${Math.floor(bp)}`, build: () => describeNode(k, bp), box: { x: px(start), width: axis.pxEnd(end) - px(start) } };
    }
    /* The section round the pointer: what the bar draws as one. */
    const binBp = sectionBpAt(scale);
    const bin = Math.floor(bp / binBp);
    const from = Math.max(model.origin, bin * binBp);
    const to = Math.min(model.end, (bin + 1) * binBp);
    if (to <= from) return null;
    const key = `bin:${bin}`;
    return { key, hover: `${key}:${Math.floor(bp / pointBases(scale))}`, build: () => describeBin(from, to, bp), box: { x: px(from), width: axis.pxEnd(to) - px(from) } };
  };
  const onMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (cardKeptOpen() || hoverHeld(event)) {
      hideHover();
      outline(null);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const target = targetAt(event.clientX - box.left);
    if (!target) {
      hideHover();
      outline(null);
      return;
    }
    outline(target.box);
    hoverCard.current?.show(target.hover, target.build, event.clientX, event.clientY);
  };
  const onLeave = () => {
    hideHover();
    outline(null);
  };
  const onClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.stopPropagation();
    /* The release of a pan picks nothing (dragGuard.ts). */
    if (clickWasDrag()) return;
    const box = event.currentTarget.getBoundingClientRect();
    const target = targetAt(event.clientX - box.left);
    hideHover();
    /* A second click on what the card is about closes it (the user,
       2026-12-06: "clicking the same area make the popup close"). */
    if (target && (card?.key === target.key || shutBy(target.key))) setCard(null);
    else if (target) setCard({ ...target.build(), x: event.clientX, y: event.clientY, box: target.box, key: target.key });
  };

  /* A site's card from its roof in the strip (siteCard.ts): on a click
     only since 2026-12-23 (the user: "nested/multi popup will only open if
     we click the boundry line or the triangle area above the ruler remove
     hover"). A hover showed it from 2026-12-06 until then. */
  const siteCard = (key: string): CardContent | null => siteCardOf(model, key);
  /* A copies stretch's card from its roof (copyStretch.ts): what repeats
     and where, then what each haplotype on screen reads there, the readings
     that differ from the reference's first. A row is listed only where its
     reading is exact (the user, 2026-12-07: "otherwise don't try to count
     them"); the rest are counted under one line. */
  const copiesCard = (key: string): CardContent | null => {
    const stretch = model.copies?.find((one) => one.key === key);
    if (!stretch) return null;
    const by = new Map<string, Set<string>>();
    const unread = new Set<string>();
    for (const lane of model.allLanes ?? model.lanes) {
      if (lane.isReference) continue;
      for (const row of lane.rows) {
        const reading = readingOf(stretch, row);
        if (reading) {
          const words = readingText(reading, stretch, referenceName);
          by.set(words, (by.get(words) ?? new Set()).add(lane.label));
        } else if (row.parts.some((part) => part.inCopies === key)) unread.add(lane.label);
      }
    }
    const same = `the same as ${referenceName}`;
    const groups = [...by]
      .sort((a, b) => Number(a[0] === same) - Number(b[0] === same) || b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1))
      .map(([words, who]) => ({ head: `${words} · ${who.size.toLocaleString()}`, items: [...who].map((label): CardItem => ({ key: label, line: label, details: [] })) }));
    if (unread.size) groups.push({ head: `changed, not counted · ${unread.size.toLocaleString()}`, items: [...unread].map((label): CardItem => ({ key: label, line: label, details: [] })) });
    return {
      title: `Copies stretch · ${span(stretch.refAt, stretch.refAt + stretch.refLen)}`,
      fit: true,
      lines: [
        `${referenceName} reads ${unitWords(stretch.unit)} ${stretch.copies.toLocaleString()} times here (${stretch.refLen.toLocaleString()} bp)${stretch.cut ? "; it runs on past what is loaded, so no haplotype is counted" : ""}`,
        limitWords(baseChecks().copies),
        ...(groups.length ? ["the haplotypes on screen, by what they read here:"] : []),
      ],
      groups,
    };
  };
  /* A section's card: a site's alleles, or a copies stretch's readings. */
  const sectionCard = (line: SiteLine): CardContent | null => (line.kind === "copies" ? copiesCard(line.key) : siteCard(line.key));
  /* What the card that a press closed was about, and which press: the
     click of that same press on the same thing leaves it closed. */
  const closedOn = useRef<{ key: string; press: number } | null>(null);
  const closeCard = () => {
    closedOn.current = card ? { key: card.key, press: pressId() } : null;
    setCard(null);
  };
  const shutBy = (key: string): boolean => {
    const shut = closedOn.current;
    closedOn.current = null;
    return !!shut && shut.key === key && shut.press === pressId();
  };
  const onSiteMove = (line: SiteLine) => (event: React.MouseEvent<HTMLDivElement>) => {
    if (hoverHeld(event)) {
      setSiteHot(null);
      hideHover();
      return;
    }
    setSiteHot(line.key);
    /* A site's roof lights its lines and shows no card: a click opens it.
       A copies stretch's keeps its hover card. */
    if (cardKeptOpen() || line.kind !== "copies") {
      hideHover();
      return;
    }
    hoverCard.current?.show(`site:${line.key}`, () => sectionCard(line), event.clientX, event.clientY);
  };
  const onSiteLeave = () => {
    setSiteHot(null);
    hideHover();
  };
  const onSiteClick = (line: SiteLine) => (event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (clickWasDrag()) return;
    hideHover();
    if (card?.key === `site:${line.key}` || shutBy(`site:${line.key}`)) {
      setCard(null);
      return;
    }
    const built = sectionCard(line);
    if (built) setCard({ ...built, x: event.clientX, y: event.clientY, box: { x: line.left, width: Math.max(1, line.right - line.left) }, key: `site:${line.key}` });
  };

  return (
    <>
    <div className="pgv-refstrip" style={{ width, height: REF_STRIP_H }}>
      <SiteLines lines={siteLines} width={width} height={REF_STRIP_H} apex={STRIP_APEX} />
      {/* A site's stretch of the strip and its roof: the pointer on it lights the site, and a click opens its card (a copies stretch's shows on a hover too). The widest first, so a site inside another, or one that starts where a longer one does, is on top and can be reached. */}
      {[...siteLines].sort((a, b) => b.right - b.left - (a.right - a.left)).map((line) => {
        const wide = Math.max(STRIP_SITE_MIN_PX, line.right - line.left);
        return (
          <div
            key={`area ${line.key}`}
            className="pgv-strip-site"
            style={{ left: (line.left + line.right) / 2 - wide / 2, width: wide, height: REF_STRIP_H }}
            onMouseMove={onSiteMove(line)}
            onMouseLeave={onSiteLeave}
            onClick={onSiteClick(line)}
          />
        );
      })}
    </div>
    <div className="pgv-refbar" style={{ width, height }} onMouseLeave={onLeave}>
      <canvas
        ref={ref}
        className="pgv-refbar-canvas"
        width={backing.width}
        height={backing.height}
        style={{ width, height }}
        onMouseMove={onMove}
        onClick={onClick}
      />
      <svg className="pgv-svg pgv-over" width={width} height={height}>
        <AeroDefs />
        <AeroOutline kind="hover" groupRef={hoverBoxRef} />
        {card && <AeroOutline kind="kept" box={{ x: card.box.x, y: 0, width: Math.max(1, card.box.width), height }} />}
      </svg>
      {card && (
        <KeptPanel x={card.x} y={card.y} floor={cardFloor(card)} floorHeight={cardFloorHeight(card)} onClose={closeCard}>
          <CardBody card={card} openItems={openItems} onToggle={toggleItem} kept />
        </KeptPanel>
      )}
      <HoverCard ref={hoverCard} />
    </div>
    </>
  );
}

export default memo(RefBar);
