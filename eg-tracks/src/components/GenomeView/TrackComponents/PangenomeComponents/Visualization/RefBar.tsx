import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AeroDefs, AeroOutline, placeOutline } from "./AeroOutline";
import type { ReactNode } from "react";
import type { LinearModel } from "./linearModel";
import type { LinearAxis } from "./linearAxis";
import { backingSize, fitCanvas, useScreenSize } from "./canvasScreen";
import type { FittedCanvas } from "./canvasScreen";
import { CardBody, HoverCard, cardKeptOpen, cardSequence } from "./Cards";
import type { CardContent, CardItem, HoverCardHandle } from "./Cards";
import KeptPanel from "./KeptPanel";
import { GRAPH_BAR_H, REF_STRIP_H } from "./laneLayout";
import SiteLines, { setSiteHot } from "./SiteLinesLayer";
import { clickWasDrag, hoverHeld, onPress, pressId } from "./dragGuard";
import { sectionsOf, siteLinesOf } from "./siteLines";
import { siteShown, useVariantShow } from "./variantShow";
import type { SiteLine } from "./siteLines";
import { baseChecks } from "./baseChecks";
import { fillDashed, gapDash } from "./gapDash";
import { limitWords, readingOf, readingText, unitWords } from "./copyStretch";
import { siteReadingOf, versionSeqOf } from "./nestedMarks";
import type { SiteDrawingData, SiteRow } from "./siteDrawing";
import { cardSize } from "./cardSize";
import type { Step } from "./alignment";

/** How far down the strip a site's two lines meet: the point of its "/\".
    No number is written over it (the user, 2026-12-06: "Remove the number
    above the nested and multi section"; the count of alleles stood there
    that morning). The site's card, on the pointer, lists its alleles. */
const STRIP_APEX = 4;
/** The least width of a site's stretch of the strip that takes the pointer. */
const STRIP_SITE_MIN_PX = 10;
import { binBpAt } from "./bins";
import { RATE_MIN_BP } from "./barTiers";
import { reverseComplement } from "./alignment";
import {
  BREAKS_PER_KB,
  LINE_INK,
  REF_INK,
  STRIPE_INKS,
  STRIPE_OF_BAR,
  breakClass,
  breaksOf,
  refBarOf,
  refBases,
  refStepAt,
  refStepsIn,
} from "./refBarRule";
import type { RefBarDrawing } from "./refBarRule";

/* ══════════════════════════════════════════════════════════════════════════
   The ref bar: the reference's own row in the linear view, painted from
   refBarRule.ts's rule (PLAN-zoomed-out.md, section 7). One canvas the band's
   width, GRAPH_BAR_H tall, in the graph's own track row, under the strip
   where the sites' lines are joined and counted (siteLines.ts): the slate bar,
   the stripes, the lines, the letters, in that order. A hover shows a
   card and a click keeps it: a node's at a pixel a base or more, the
   hover bin's under it, as the bars' cards go (LinearView.tsx).
   ══════════════════════════════════════════════════════════════════════════ */

/** Under a pixel a base a hover reads the bin round the pointer, the
    smallest grid bin at least this wide (as the bars'). */
const HOVER_BIN_PX = 16;
/** A bin's card lists its nodes while there are this many or fewer. */
const LIST_NODES = 20;
const MONO_STACK = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const LETTER_INK = "#ffffff";
const LETTER_SAMPLE = "ACGTN";
const INK_PROBE_SIZE = 100;
/** The shades' words, by class (refBarRule.ts's BREAKS_PER_KB). */
export const SHADE_WORDS: readonly string[] = [`under ${BREAKS_PER_KB[0]}`, `${BREAKS_PER_KB[0]}–${BREAKS_PER_KB[1]}`, `${BREAKS_PER_KB[1]}–${BREAKS_PER_KB[2]}`, `${BREAKS_PER_KB[2]} or more`];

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

  /* The stripes, in the middle half. */
  const top = Math.round(ph * STRIPE_OF_BAR[0]);
  const bottom = Math.round(ph * STRIPE_OF_BAR[1]);
  for (const stripe of drawing.stripes) {
    const a = Math.max(0, X(stripe.from));
    const b = Math.min(pw, Math.max(a + 1, X(stripe.to)));
    if (b <= a) continue;
    ctx.fillStyle = STRIPE_INKS[stripe.cls];
    ctx.fillRect(a, top, b - a, bottom - top);
  }

  /* The lines, a CSS pixel wide. */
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
  ctx.font = `${INK_PROBE_SIZE}px ${MONO_STACK}`;
  const probe = ctx.measureText(LETTER_SAMPLE);
  const above = (probe.actualBoundingBoxAscent / INK_PROBE_SIZE) * fontPx;
  const below = (probe.actualBoundingBoxDescent / INK_PROBE_SIZE) * fontPx;
  ctx.font = `${fontPx}px ${MONO_STACK}`;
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
      ctx.fillText(shown.charAt(i), Math.round(axis.px(a + i + 0.5) * sx - advance / 2), baseline);
    }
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
  /* Every break, in order, for a bin card's counts. */
  const breaks = useMemo(() => breaksOf(model), [model]);
  const breaksIn = (from: number, to: number) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < from) lo = mid + 1;
      else hi = mid;
    }
    let n = 0;
    for (let i = lo; i < breaks.length && breaks[i] < to; i++) n++;
    return n;
  };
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

  /** A node of the reference walk, step k. */
  const describeNode = (k: number): CardContent => {
    const step = model.refSteps[k];
    const start = model.origin + model.refOffset[k];
    const end = model.origin + model.refOffset[k + 1];
    const raw = model.graph.seq.get(step.id) ?? "";
    const shown = step.reverse ? reverseComplement(raw) : raw;
    const rows = lanesOf.get(step.id) ?? [];
    return {
      title: `node ${step.id}`,
      lines: [
        <>
          {coordLabel(`Reference (${referenceName})`)} {refCoord(span(start, end))} · {(end - start).toLocaleString()} bp
        </>,
        `on the reference walk${step.reverse ? ", read on its reverse strand" : ""}`,
        ...linkLines(step.id, step.reverse),
        <>reads {cardSequence(shown)}</>,
        `in the rows shown: ${rows.length ? rows.join(", ") : "none"}`,
        ...carriersLine(step.id),
      ],
      groups: [],
    };
  };

  /** The hover bin [from, to): the reference's nodes there. */
  const describeBin = (from: number, to: number): CardContent => {
    const steps = refStepsIn(model, from, to);
    const first = steps ? steps[0] : 0;
    const last = steps ? steps[1] : 0;
    const nodes: Array<{ k: number; start: number; end: number }> = [];
    for (let k = first; k < last; k++) {
      nodes.push({ k, start: model.origin + model.refOffset[k], end: model.origin + model.refOffset[k + 1] });
    }
    const starting = nodes.filter((node) => node.start >= from).length;
    const here = breaksIn(from, to);
    const perKb = (here * 1000) / Math.max(1, to - from);
    /* The cells the bin touches: their rates and shades. */
    const cellBp = drawing.cellBp;
    const cells: string[] = [];
    for (let c = Math.floor(from / cellBp); c * cellBp < to; c++) {
      const a = Math.max(model.origin, c * cellBp);
      const b = Math.min(model.end, (c + 1) * cellBp);
      if (b <= a) continue;
      const rate = (breaksIn(a, b) * 1000) / Math.max(RATE_MIN_BP, b - a);
      cells.push(`${Math.round(rate).toLocaleString()} per kb (${SHADE_WORDS[breakClass(rate)]})`);
    }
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
    return {
      title: `${referenceName} · ${span(from, to)}`,
      lines: [
        `${(to - from).toLocaleString()} bp of the reference in ${plural(nodes.length, "node")}, ${starting} of them starting here`,
        `${Math.round(perKb).toLocaleString()} node breaks per kb here${cells.length ? `; its ${cells.length === 1 ? "cell" : "cells"} ${cells.join(" and ")}` : ""}`,
        ...(longest ? [`the longest: node ${model.refSteps[longest.k].id}, ${(longest.end - longest.start).toLocaleString()} bp`] : []),
        ...(nodes.length > LIST_NODES ? [`${nodes.length.toLocaleString()} nodes: too many to list here (${LIST_NODES} at most)`] : []),
      ],
      action: onZoomTo ? { label: "Zoom in here", run: () => onZoomTo(from, to, contig) } : undefined,
      groups: nodes.length <= LIST_NODES ? [{ head: `Nodes (${nodes.length})`, items }] : [],
    };
  };

  /** What is under the pointer: a node, or the hover bin. */
  const targetAt = (at: number): { key: string; build: () => CardContent; box: Box } | null => {
    /* In a gap the reference has no bases: nothing to point at. */
    if (axis.gapAt(at)) return null;
    const bp = axis.bpAt(at);
    if (scale >= 1) {
      const k = refStepAt(model, Math.floor(bp));
      if (k < 0) return null;
      const start = model.origin + model.refOffset[k];
      const end = model.origin + model.refOffset[k + 1];
      return { key: `node:${model.refSteps[k].id}`, build: () => describeNode(k), box: { x: px(start), width: axis.pxEnd(end) - px(start) } };
    }
    const binBp = binBpAt(scale, HOVER_BIN_PX);
    const bin = Math.floor(bp / binBp);
    const from = Math.max(model.origin, bin * binBp);
    const to = Math.min(model.end, (bin + 1) * binBp);
    if (to <= from) return null;
    return { key: `bin:${bin}`, build: () => describeBin(from, to), box: { x: px(from), width: axis.pxEnd(to) - px(from) } };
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
    hoverCard.current?.show(target.key, target.build, event.clientX, event.clientY);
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

  /* A site's card from its count or its roof in the strip (the user,
     2026-12-06: "hovering the top part of multi or nested show the popup
     too"): the same drawing a row's bullet shows, with no row marked as
     this walk's. From the band's tally (nestedMarks.ts siteReadingOf). */
  const siteCard = (key: string): CardContent | null => {
    const reading = siteReadingOf(model.carriers, key);
    const site = model.sites.find((one) => one.key === key);
    if (!reading || !site) return null;
    const [left, right] = key.split(">");
    const k0 = model.refSteps.findIndex((s) => s.id === left);
    const k1 = k0 < 0 ? -1 : model.refSteps.findIndex((s, k) => k > k0 && s.id === right);
    if (k0 < 0 || k1 < 0) return null;
    const versionSeq = versionSeqOf(model.graph.seq, model.carriers?.versionNodes);
    const seqOf = (s: Step): string | null => versionSeq(s) || null;
    /* The walks on screen that read each allele, as a row's card names
       them (LinearView.tsx versionsCard). */
    const handles = (steps: Step[]) => steps.map((s) => `${s.id}${s.reverse ? "-" : "+"}`).join(" ");
    const readBy = new Map<string, string[]>();
    for (const lane of model.allLanes ?? model.lanes) {
      if (lane.isReference) continue;
      const keys = new Set<string>();
      for (const r of lane.rows) {
        const a = r.steps.findIndex((s) => s.node === left);
        const b = a < 0 ? -1 : r.steps.findIndex((s, i) => i > a && s.node === right);
        if (b > a && a >= 0) {
          keys.add(handles(r.steps.slice(a + 1, b).map((s) => ({ id: s.node, reverse: !!s.reverse }))));
          continue;
        }
        const c = r.steps.findIndex((s) => s.node === right);
        const d = c < 0 ? -1 : r.steps.findIndex((s, i) => i > c && s.node === left);
        if (d > c && c >= 0) keys.add(handles(r.steps.slice(c + 1, d).reverse().map((s) => ({ id: s.node, reverse: !s.reverse }))));
      }
      for (const one of keys) readBy.set(one, [...(readBy.get(one) ?? []), lane.label]);
    }
    const refNodes = model.refSteps.slice(k0 + 1, k1);
    const rows: SiteRow[] = [
      { key: "ref", nodes: refNodes, count: reading.straight, mine: false, commonest: false, ref: true, names: readBy.get(handles(refNodes)) ?? [], ...(reading.straightWho ? { readers: reading.straightWho } : {}) },
      ...reading.alleles.map((v, i) => ({ key: `v${i}`, nodes: v.nodes, count: v.count, mine: false, commonest: i === 0, ref: false, names: readBy.get(handles(v.nodes)) ?? [], ...(v.who ? { readers: v.who } : {}) })),
    ];
    const drawing: SiteDrawingData = {
      refNodes,
      anchors: [model.refSteps[k0], model.refSteps[k1]],
      rows,
      total: reading.total,
      partial: reading.partial,
      seqOf,
      maxWidth: Math.max(220, cardSize().width - 40),
      refName: referenceName,
      at: [where(site.refAt), (site.refAt + site.refLen).toLocaleString()],
      nested: reading.nested,
    };
    return { title: "", fit: true, lines: [], groups: [], drawing };
  };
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
    if (cardKeptOpen()) {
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
      {/* A site's stretch of the strip and its roof: the pointer on it lights the site and shows its card. The widest first, so a site inside another, or one that starts where a longer one does, is on top and can be reached. */}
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
        <KeptPanel x={card.x} y={card.y} onClose={closeCard}>
          <CardBody card={card} openItems={openItems} onToggle={toggleItem} kept />
        </KeptPanel>
      )}
      <HoverCard ref={hoverCard} />
    </div>
    </>
  );
}

export default memo(RefBar);
