import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Step } from "./alignment";

/* ══════════════════════════════════════════════════════════════════════════
   The drawing on a site's card (PLAN-card.md, 2026-11-10; laid out again
   by PLAN-site-bullets.md, the user, 2026-12-06): the site's alleles as
   rows, and nothing else on the card.

   - The key: a node shape in each colour the drawing uses, teal
     "Multiallelic" (an allele's node the reference does not read here) and
     violet "Nested" (a node of a smaller sealed site inside an allele).
   - The left anchor node once, at the top left, with the place the site
     starts; a line down from it; each allele a row branching from that
     line and joining the right anchor's, at the top right with the place
     the site ends. No anchor boxes on every row.
   - Before a row, a name on two rows only: the reference's on its row,
     and this walk's on its own (outlined) when the card was opened from a
     walk's mark. At each row's right, how many haplotypes read it, as a
     small button with an arrow: clicked on a kept card, it lists them all
     under the drawing (the user, 2026-12-06: "dont show all the names of
     the hap in popup, show the ref name then the number, when clicking the
     number ... expands to show all the haps of the one you clicked").
   - A line through each row joins its nodes. Two nodes side by side touch,
     a thin light line between them (since 2026-12-08, the user: "nested /
     multi popup. Make remove the space between each nodes"; 2 px apart
     until then). Where a row has no bases another row has - an allele's
     deletion, or the reference where an allele inserts - a thin red node
     shape lies on its line across that stretch ("for deletion, make a thin
     redish node shape across the area where that hap/ref don't have that
     base or node"; until then the line ran alone there).
   - Bases mode is a grid: one cell a base, a node's box as wide as its
     bases, each letter in its cell, so rows line up base by base ("each
     letter needs to have a certain width instead of centering"). Nodes
     mode: every node a box of one width with its short id. A card starts
     in bases mode whenever its bases were sent ("default it to base
     mode"), however wide: the drawing scrolls; until then it started in
     nodes mode where bases would not fit the card.

   Columns are the reference's nodes between the anchors, with room before
   a column for nodes some allele inserts there. A row is laid out by the
   pointer's rules 1 and 3 (a node the reference reads at or after the
   pointer anchors; any other is pending), as the merge stepper in
   claude-memory/diagrams. Pending nodes that stand in for reference
   nodes start where those start and run base by base against them;
   inserted ones end where the next column starts. Columns every allele
   passes alike fold into one "…" column.
   ══════════════════════════════════════════════════════════════════════════ */

export interface SiteRow {
  key: string;
  /** The nodes between the anchors, in the order read; none for a
      deletion. */
  nodes: Step[];
  /** Haplotypes reading it. */
  count: number;
  /** This walk's own reading. */
  mine: boolean;
  commonest: boolean;
  /** The reference's own reading. */
  ref: boolean;
  /** The walks on screen that read it, the walk under the pointer first;
      the reference's name is added on its row. */
  names?: string[];
  /** This walk's allele where the band's tally does not hold it: a
      haplotype is counted once, by another of its passes. Its count is 0. */
  untallied?: boolean;
  /** Every haplotype of the graph that reads it, by name, where the band's
      tally lists them (subgraph.ts versionWho): shown when its count is
      clicked. */
  readers?: string[];
}

export interface SiteDrawingData {
  /** The reference's steps strictly between the anchors. */
  refNodes: Step[];
  anchors: [Step, Step];
  /** The reference row first, then the readings by count. */
  rows: SiteRow[];
  /** Haplotypes counted at the site. */
  total: number;
  /** Haplotypes reaching only one of the two anchors: not rows. */
  partial: number;
  /** A node's bases on the reference's strand; null where the band does
      not have them. */
  seqOf: (step: Step) => string | null;
  /** The card's width (the drawing scrolls past it). */
  maxWidth: number;
  /** The reference's name, for its row. */
  refName?: string;
  /** Where the site starts and ends on the reference, as the cards write
      a place: beside the two anchors, in the reference's blue. */
  at?: [string, string];
  /** This walk's own stretch between the two anchors: its name, and its
      contig and range, written under the drawing in the haplotype's green
      (the user, 2026-12-06: "show the hap's contig and range too ... make
      it green, make the ref blue"). None on the reference bar's card. */
  own?: { name: string; where: string };
  /** The smaller sealed sites inside the alleles, each by its two anchor
      nodes' ids: an allele's own nodes between the two are the nested
      part, drawn violet. An id that is one of the site's own anchors
      stands for that end of the row. */
  nested?: Array<{ from: string; to: string }>;
}

type Mode = "bases" | "nodes";

/** A row's pieces on the reference columns, by the pointer's rules 1 and
    3: an anchor at a column, or a bubble - the pending nodes before the
    next anchor, over the columns [from, to) it skips. */
type Piece = { kind: "anchor"; k: number; step: Step } | { kind: "bubble"; from: number; to: number; pending: Step[] };

export function layOutRow(refNodes: Step[], nodes: Step[]): Piece[] {
  const pieces: Piece[] = [];
  let p = 0;
  let pending: Step[] = [];
  for (const step of nodes) {
    let k = -1;
    for (let t = p; t < refNodes.length; t++) {
      if (refNodes[t].id === step.id && refNodes[t].reverse === step.reverse) {
        k = t;
        break;
      }
    }
    if (k < 0) {
      pending.push(step);
      continue;
    }
    if (pending.length || k > p) pieces.push({ kind: "bubble", from: p, to: k, pending });
    pieces.push({ kind: "anchor", k, step });
    p = k + 1;
    pending = [];
  }
  if (pending.length || p < refNodes.length) pieces.push({ kind: "bubble", from: p, to: refNodes.length, pending });
  return pieces;
}

/** How many rows show before "show all". */
const SHOWN = 4;
const ROW_H = 22;
const BOX_H = 16;
/** The top line: the two anchors and the site's places. */
const HEAD_H = 24;
/** Bases mode: a base's cell. Nodes mode: a node's box. */
export const CELL_W = 10;
const NODE_W = 38;
/** A box is drawn this much inside its cells on each side: none, so two
    nodes side by side touch (1 until 2026-12-08, 2 px apart). A thin light
    line marks where they meet. */
const INSET = 0;
/** A node's corners: small, so two that touch leave no notch to speak of. */
const BOX_ROUND = 1.5;
/** The thin red shape where a row has no bases another row has. */
const GAP_H = 5;
const FOLD_W = 28;
/** Columns every reading passes alike fold when a run is this long. */
const FOLD_MIN = 3;
/** An anchor shows at most this many of its bases, those next to the site. */
const ANCHOR_BASES = 5;
/** From an anchor's box to the line down from it, and from that line to
    the first column. */
const TRUNK_IN = 8;
const TRUNK_GAP = 8;
/** The count's button, after the row's name and before the row: the
    number and its arrow ("show the ref name then the number"). On the
    left, so it is in reach where a wide drawing scrolls. */
const COUNT_W = 46;
const NAME_CHAR_W = 6.1;

interface Column {
  /** The reference steps it stands for: one, or a folded run. */
  steps: Step[];
  /** Its first step's index among the reference nodes. */
  k: number;
  folded: boolean;
  width: number;
  x: number;
}

/** The short form of a node's id: its last three digits. */
const shortId = (step: Step) => `…${step.id.slice(-3)}${step.reverse ? "−" : ""}`;

/** A row's box on the grid: a node at its x-range. */
export interface SiteBox {
  x: number;
  w: number;
  step: Step;
  /** Not one of the reference's nodes here. */
  own: boolean;
  /** A node of a smaller sealed site inside the allele. */
  nested: boolean;
  folded?: Column;
  /** In bases mode, where each of its bases' cells starts, when they are
      not side by side from `x`: an allele standing in for a stretch of the
      reference keeps base by base to the reference's cells, and skips the
      room another allele's insertion opened inside the stretch. */
  cells?: number[];
}

export interface SiteLayout {
  columns: Column[];
  /** Where the columns start and end: the grid, without the names, the
      anchors or the counts. */
  x0: number;
  xEnd: number;
  /** Each row's boxes, in the rows' order. */
  boxes: SiteBox[][];
}

/** Which of a row's nodes are the nested part: its own nodes between the
    two anchors of a smaller sealed site. */
function nestedOf(data: SiteDrawingData, nodes: Step[], refIds: Set<string>): boolean[] {
  const out = nodes.map(() => false);
  for (const site of data.nested ?? []) {
    const a = site.from === data.anchors[0].id ? -1 : nodes.findIndex((step) => step.id === site.from);
    const b = site.to === data.anchors[1].id ? nodes.length : nodes.findIndex((step, i) => i > a && step.id === site.to);
    if ((a < 0 && site.from !== data.anchors[0].id) || b < 0 || b <= a) continue;
    /* The whole row is not a smaller site. */
    if (a === -1 && b === nodes.length) continue;
    for (let i = a + 1; i < b; i++) if (!refIds.has(nodes[i].id)) out[i] = true;
  }
  return out;
}

/** The grid of a site's rows in a mode, from `x0`: the columns, the room
    before each, and every row's boxes. Pure, so the check can read it. */
export function siteLayout(data: SiteDrawingData, mode: Mode, x0 = 0): SiteLayout {
  const { refNodes, rows, seqOf } = data;
  /* The columns: the reference's nodes between the anchors; at an
     insertion site, where the reference has none, the commonest reading's
     nodes instead, so readings that share nodes line up (the user: "the
     letters dont look aligned"). A node is drawn as the reference's only
     when the reference reads it. */
  const axis = refNodes.length ? refNodes : (rows.find((row) => row.commonest)?.nodes ?? []);
  const refIds = new Set(refNodes.map((step) => step.id));
  const laid = rows.map((row) => (row.ref ? null : layOutRow(axis, row.nodes)));
  const widthOf = (step: Step) => (mode === "bases" ? Math.max(1, (seqOf(step) ?? "").length) * CELL_W : NODE_W);
  const runWidth = (steps: Step[]) => steps.reduce((w, step) => w + widthOf(step), 0);
  /* The room before column k: the widest pending run ending there,
     beyond the reference columns it replaces. */
  const slot: number[] = new Array(axis.length + 1).fill(0);
  for (const pieces of laid) {
    if (!pieces) continue;
    for (const piece of pieces) {
      if (piece.kind !== "bubble") continue;
      slot[piece.to] = Math.max(slot[piece.to], runWidth(piece.pending) - runWidth(axis.slice(piece.from, piece.to)));
    }
  }
  /* A column every reading anchors (or skips with the whole site, as a
     deletion does), with no room before it, is the same in every
     reading: runs of them fold. */
  const alike = axis.map(
    (_, k) => laid.every((pieces, i) => !pieces || rows[i].nodes.length === 0 || pieces.some((piece) => piece.kind === "anchor" && piece.k === k)) && !slot[k],
  );
  const columns: Column[] = [];
  let k = 0;
  while (k < axis.length) {
    let end = k;
    while (end < axis.length && alike[end] && (end === k || !slot[end])) end += 1;
    if (end - k >= FOLD_MIN) {
      columns.push({ steps: axis.slice(k, end), k, folded: true, width: FOLD_W, x: 0 });
      k = end;
    } else {
      columns.push({ steps: [axis[k]], k, folded: false, width: widthOf(axis[k]), x: 0 });
      k += 1;
    }
  }
  let x = x0;
  const colX: number[] = new Array(axis.length).fill(0);
  for (const column of columns) {
    x += slot[column.k];
    column.x = x;
    /* Inside an unfolded column its one step; a folded one's steps share its x. */
    for (let j = 0; j < column.steps.length; j++) colX[column.k + j] = x;
    x += column.width;
  }
  const xEnd = x + slot[axis.length];
  const colOf = (kk: number) => columns.find((column) => kk >= column.k && kk < column.k + column.steps.length)!;

  const boxes = rows.map((row, r): SiteBox[] => {
    const out: SiteBox[] = [];
    const nested = nestedOf(data, row.nodes, refIds);
    const nestedAt = (step: Step) => nested[row.nodes.indexOf(step)] ?? false;
    if (row.ref) {
      /* At an insertion site the reference has nothing between the anchors. */
      if (!refNodes.length) return out;
      for (const column of columns) out.push({ x: column.x, w: column.width, step: column.steps[0], own: false, nested: false, folded: column.folded ? column : undefined });
      return out;
    }
    for (const piece of laid[r] ?? []) {
      if (piece.kind === "anchor") {
        const column = colOf(piece.k);
        const own = !refIds.has(piece.step.id);
        if (column.folded) {
          if (piece.k === column.k) out.push({ x: column.x, w: column.width, step: column.steps[0], own, nested: false, folded: column });
        } else out.push({ x: column.x, w: column.width, step: piece.step, own, nested: own && nestedAt(piece.step) });
        continue;
      }
      if (!piece.pending.length) continue;
      /* A bubble: nodes standing in for reference nodes start where those
         start, each as wide as its own bases, so they read base by base
         against the reference above; what they have beyond runs into the
         room before the next column. Nodes inserted before a column end
         where it starts. */
      const to = piece.to < axis.length ? colX[piece.to] : xEnd;
      if (piece.to <= piece.from) {
        let at = to - runWidth(piece.pending);
        for (const step of piece.pending) {
          const w = widthOf(step);
          const own = !refIds.has(step.id);
          out.push({ x: at, w, step, own, nested: own && nestedAt(step) });
          at += w;
        }
        continue;
      }
      /* Standing in for reference columns: laid over those columns' own
         cells, left to right, passing over the room before a column inside
         the stretch (another allele's insertion there); what it has beyond
         the stretch runs on after its last column (the review, 2026-12-06:
         XYZ for ABC sat under an insertion's room, not under B and C). */
      const spans: Array<{ at: number; x: number; w: number }> = [];
      let packed = 0;
      for (let kk = piece.from; kk < piece.to; kk++) {
        const w = widthOf(axis[kk]);
        spans.push({ at: packed, x: colX[kk], w });
        packed += w;
      }
      const last = spans[spans.length - 1];
      const xOf = (off: number) => {
        for (const span of spans) if (off < span.at + span.w) return span.x + (off - span.at);
        return last.x + last.w + (off - packed);
      };
      const unit = mode === "bases" ? CELL_W : NODE_W;
      let off = 0;
      for (const step of piece.pending) {
        const w = widthOf(step);
        const own = !refIds.has(step.id);
        const cells: number[] = [];
        for (let o = 0; o < w; o += unit) cells.push(xOf(off + o));
        const x = cells[0];
        const end = cells[cells.length - 1] + unit;
        const apart = end - x !== w;
        out.push({ x, w: end - x, step, own, nested: own && nestedAt(step), ...(apart && mode === "bases" ? { cells } : {}) });
        off += w;
      }
    }
    return out;
  });
  return { columns, x0, xEnd, boxes };
}

/** Where each row has no bases that another row has: the stretches of the
    grid some row's boxes cover and the row's own do not, a pixel wide at
    least. Over every row, shown or not, so a row's shape does not change
    with "show all". */
export function gapsOf(boxes: SiteBox[][]): Array<Array<{ x: number; w: number }>> {
  const merged = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
      const last = out[out.length - 1];
      if (last && a <= last[1] + 0.5) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  };
  const all = merged(boxes.flat().map((b) => [b.x, b.x + b.w]));
  return boxes.map((row) => {
    const own = merged(row.map((b) => [b.x, b.x + b.w]));
    const out: Array<{ x: number; w: number }> = [];
    for (const [a, b] of all) {
      let at = a;
      for (const [p, q] of own) {
        if (q <= at || p >= b) continue;
        if (p > at) out.push({ x: at, w: p - at });
        at = Math.max(at, q);
      }
      if (b > at) out.push({ x: at, w: b - at });
    }
    return out.filter((g) => g.w >= 1);
  });
}

/** The mode a card starts in: bases whenever every node's bases were sent
    (the user, 2026-12-08: "default it to base mode"), else nodes. */
export const startMode = (canBases: boolean): Mode => (canBases ? "bases" : "nodes");

/** A row's names, as written before it: the reference's on its row, this
    walk's on its own (its first name: LinearView lists it first). No other
    row is named: who reads it is behind its count. */
export function namesOf(row: SiteRow, refName: string | undefined): { first: string; rest: string } {
  const all = [...(row.ref && refName ? [refName] : []), ...(row.mine && row.names?.[0] ? [row.names[0]] : [])];
  return { first: all[0] ?? "", rest: all.slice(1).join(" ") };
}

export function SiteDrawing({ data, kept }: { data: SiteDrawingData; kept: boolean }): ReactNode {
  const { rows, seqOf } = data;
  /* Bases can be shown only where every node drawn has them. */
  const canBases = useMemo(() => rows.every((row) => row.nodes.every((step) => seqOf(step) !== null)), [rows, seqOf]);
  const basesOf = (step: Step) => seqOf(step) ?? "";

  /* The names before the rows, and the room they take. */
  const named = useMemo(() => rows.map((row) => namesOf(row, data.refName)), [rows, data.refName]);
  const nameW = Math.min(190, Math.max(40, ...named.map((n) => (n.first.length + (n.rest ? n.rest.length + 1 : 0)) * NAME_CHAR_W + 10)));
  /* The anchors' boxes: the bases next to the site, or the node's id. */
  const anchorText = (mode: Mode, side: 0 | 1) => {
    const step = data.anchors[side];
    const bases = basesOf(step);
    if (mode === "nodes" || !bases) return { text: shortId(step), cells: 0 };
    const cut = side === 0 ? bases.slice(-ANCHOR_BASES) : bases.slice(0, ANCHOR_BASES);
    return { text: cut, cells: cut.length, more: bases.length > cut.length };
  };
  const anchorW = (mode: Mode, side: 0 | 1) => {
    const a = anchorText(mode, side);
    return a.cells ? a.cells * CELL_W + (a.more ? CELL_W : 0) : NODE_W;
  };
  const placeW = (text: string | undefined) => (text ? text.length * NAME_CHAR_W + 6 : 0);

  const framed = (mode: Mode) => {
    const leftW = anchorW(mode, 0);
    /* The left anchor ends TRUNK_IN past the line down from it; the grid
       starts TRUNK_GAP after that line. */
    const trunkL = Math.max(nameW + COUNT_W + 4, placeW(data.at?.[0]) + leftW - TRUNK_IN) + 0.5;
    const layout = siteLayout(data, mode, Math.round(trunkL + TRUNK_GAP));
    const trunkR = Math.round(layout.xEnd + TRUNK_GAP) + 0.5;
    const rightW = anchorW(mode, 1);
    const width = Math.max(trunkR - TRUNK_IN + rightW + placeW(data.at?.[1]), trunkR + 8) + 4;
    return { layout, trunkL, trunkR, leftW, rightW, width };
  };
  const basesFrame = useMemo(() => framed("bases"), [data, nameW]);
  const nodesFrame = useMemo(() => framed("nodes"), [data, nameW]);
  const [mode, setMode] = useState<Mode>(startMode(canBases));
  const [showAll, setShowAll] = useState(false);
  /* The row whose count was clicked: its haplotypes are listed under the drawing. */
  const [open, setOpen] = useState<string | null>(null);
  const F = mode === "bases" ? basesFrame : nodesFrame;
  const L = F.layout;
  /* Where each row has no bases another row has: a thin red shape there. */
  const gaps = useMemo(() => gapsOf(L.boxes), [L]);

  /* The rows shown: the reference's, the first few readings, and this
     walk's. */
  const shown = rows.filter((row, i) => showAll || row.ref || row.mine || i <= SHOWN);
  const hidden = rows.length - shown.length;

  const title = (step: Step) => `node ${step.id}${step.reverse ? " (other strand)" : ""} · ${basesOf(step) || "bases not sent"}${basesOf(step) ? ` (${basesOf(step).length} bp)` : ""}`;
  const classOf = (b: SiteBox) => (b.nested ? "pgv-site-nestednode" : b.own ? "pgv-site-ownnode" : "pgv-site-refnode");
  /* A node's box, a little inside its cells, and its letters: in bases
     mode one a cell, each in its cell's middle. */
  const box = (b: SiteBox, y: number) => {
    const bases = basesOf(b.step);
    /* Dark letters on the multiallelic nodes' light colour. */
    const ink = b.own && !b.nested ? "pgv-site-boxink pgv-site-boxink-own" : "pgv-site-boxink";
    return (
      <g key={`${b.x}:${b.step.id}`}>
        <rect x={b.x + INSET} y={y} width={Math.max(1, b.w - 2 * INSET)} height={BOX_H} rx={BOX_ROUND} className={classOf(b)}>
          <title>{b.folded ? `${b.folded.steps.length} nodes, ${b.folded.steps.reduce((n, s) => n + basesOf(s).length, 0)} bp, the same in every allele` : title(b.step)}</title>
        </rect>
        {b.folded ? (
          <text x={b.x + b.w / 2} y={y + 12} className="pgv-site-boxink">
            …
          </text>
        ) : mode === "bases" ? (
          [...bases].map((letter, i) => (
            <text key={i} x={(b.cells?.[i] ?? b.x + i * CELL_W) + 0.5 * CELL_W} y={y + 12} className={ink}>
              {letter}
            </text>
          ))
        ) : (
          <text x={b.x + b.w / 2} y={y + 12} className={ink}>
            {shortId(b.step)}
          </text>
        )}
      </g>
    );
  };
  const anchorBox = (side: 0 | 1) => {
    const a = anchorText(mode, side);
    const w = side === 0 ? F.leftW : F.rightW;
    const x = side === 0 ? F.trunkL + TRUNK_IN - w : F.trunkR - TRUNK_IN;
    const place = data.at?.[side];
    const letters = a.cells ? [...(side === 0 && a.more ? "…" : ""), ...a.text, ...(side === 1 && a.more ? "…" : "")] : null;
    return (
      <g key={`anchor${side}`}>
        <rect x={x + INSET} y={2} width={w - 2 * INSET} height={BOX_H} rx={3} className="pgv-site-anchor">
          <title>{`anchor: ${title(data.anchors[side])}`}</title>
        </rect>
        {letters ? (
          letters.map((letter, i) => (
            <text key={i} x={x + (i + 0.5) * CELL_W} y={14} className="pgv-site-anchor-ink">
              {letter}
            </text>
          ))
        ) : (
          <text x={x + w / 2} y={14} className="pgv-site-anchor-ink">
            {a.text}
          </text>
        )}
        {place && (
          <text x={side === 0 ? x - 4 : x + w + 4} y={14} className={`pgv-site-place${side === 0 ? " pgv-site-place-left" : ""}`}>
            {place}
          </text>
        )}
      </g>
    );
  };

  const height = HEAD_H + shown.length * ROW_H + 2;
  const lastY = HEAD_H + (shown.length - 1) * ROW_H + 3 + BOX_H / 2;
  /* The key names what the rows shown hold, not the hidden ones'. */
  const shownBoxes = shown.map((row) => L.boxes[rows.indexOf(row)]);
  const hasNested = shownBoxes.some((list) => list.some((b) => b.nested));
  const hasOwn = shownBoxes.some((list) => list.some((b) => b.own && !b.nested));
  const opened = open === null ? undefined : shown.find((row) => row.key === open && row.readers);
  return (
    <div className="pgv-site">
      <div className="pgv-site-bar">
        {/* The key: the nodes' colours, as node shapes. */}
        {hasOwn && (
          <span className="pgv-site-key">
            <i className="pgv-site-key-node pgv-site-key-multiallelic" />
            Multiallelic
          </span>
        )}
        {hasNested && (
          <span className="pgv-site-key">
            <i className="pgv-site-key-node pgv-site-key-nested" />
            Nested
          </span>
        )}
        <span className="pgv-site-bar-gap" />
        {kept ? (
          <>
            <button type="button" className={`pgv-site-switch${mode === "bases" ? " pgv-site-on" : ""}`} disabled={!canBases} title={canBases ? undefined : "some bases were not sent"} onClick={() => setMode("bases")}>
              bases
            </button>
            <button type="button" className={`pgv-site-switch${mode === "nodes" ? " pgv-site-on" : ""}`} onClick={() => setMode("nodes")}>
              nodes
            </button>
          </>
        ) : (
          <span className="pgv-site-note">{mode === "bases" ? "bases" : "nodes"}: click the mark to switch</span>
        )}
      </div>
      <div className="pgv-site-scroll">
        <svg width={F.width} height={height} viewBox={`0 0 ${F.width} ${height}`} className="pgv-site-svg" data-mode={mode}>
          {/* The two lines down from the anchors, to the last row. */}
          <path className="pgv-site-wire" d={`M${F.trunkL} ${2 + BOX_H}V${lastY}M${F.trunkR} ${2 + BOX_H}V${lastY}`} />
          {anchorBox(0)}
          {anchorBox(1)}
          {shown.map((row, i) => {
            const y = HEAD_H + i * ROW_H + 3;
            const mid = y + BOX_H / 2;
            const r = rows.indexOf(row);
            const name = named[r];
            return (
              <g key={row.key} className={`pgv-site-row${row.mine ? " pgv-site-mine" : ""}`} data-row="" data-nodes={row.nodes.map((s) => `${s.id}${s.reverse ? "-" : ""}`).join(" ")} data-count={row.count} data-ref={row.ref ? "" : undefined} data-mine={row.mine ? "" : undefined}>
                {row.mine && <rect x={1} y={y - 3} width={F.width - 2} height={ROW_H - 1} rx={4} className="pgv-site-mine-fill" />}
                <text x={F.trunkL - COUNT_W - 4} y={y + 12} className="pgv-site-who">
                  <tspan className={row.ref ? "pgv-site-who-ref" : row.mine ? "pgv-site-who-mine" : undefined}>{name.first}</tspan>
                  {name.rest ? <tspan className="pgv-site-who-mine">{` ${name.rest}`}</tspan> : null}
                </text>
                {/* The row's line, from the one anchor's line to the other's: its nodes sit on it. */}
                <path className="pgv-site-wire" d={`M${F.trunkL} ${mid}H${F.trunkR}`} />
                {/* Where it has no bases another row has: a thin red node shape on its line. */}
                {gaps[r].map((g) => (
                  <rect key={`gap ${g.x}`} className="pgv-site-gapnode" x={g.x} y={mid - GAP_H / 2} width={g.w} height={GAP_H} rx={GAP_H / 2}>
                    <title>{row.ref ? "No bases of the reference here: another allele has bases here, an insertion" : "No bases here: another allele has bases here, so this one has a deletion"}</title>
                  </rect>
                ))}
                {L.boxes[r].map((b) => box(b, y))}
                {/* A thin light line where two of its nodes meet. */}
                {L.boxes[r].map((b, k) =>
                  k > 0 && Math.abs(L.boxes[r][k - 1].x + L.boxes[r][k - 1].w - b.x) < 0.5 ? (
                    <line key={`join ${b.x}`} className="pgv-site-join" x1={b.x} x2={b.x} y1={y} y2={y + BOX_H} />
                  ) : null,
                )}
                {/* The count: a button where its haplotypes can be listed. */}
                <g
                  className={`pgv-site-chip${row.readers ? " pgv-site-chip-can" : ""}${kept && row.readers ? " pgv-site-chip-live" : ""}${opened === row ? " pgv-site-chip-open" : ""}`}
                  data-count-chip=""
                  onClick={kept && row.readers ? () => setOpen(opened === row ? null : row.key) : undefined}
                >
                  <title>
                    {row.untallied
                      ? "This walk's allele here. No haplotype is counted for it: a haplotype is counted once, by another of its passes, which reads another allele"
                      : `${row.count.toLocaleString()} of ${data.total.toLocaleString()} haplotypes read this${row.commonest ? ": the commonest" : ""}${row.readers ? (kept ? ". Click to list them" : ". Click the mark to keep this card, then the number to list them") : ""}`}
                  </title>
                  {row.readers && <rect x={F.trunkL - 4 - COUNT_W + 3} y={y} width={COUNT_W - 5} height={BOX_H} rx={BOX_H / 2} className="pgv-site-chip-box" />}
                  <text x={F.trunkL - 4 - (row.readers ? 17 : 6)} y={y + 12} className={`pgv-site-count${row.mine ? " pgv-site-count-strong" : ""}`}>
                    {row.count.toLocaleString()}
                  </text>
                  {row.readers && (
                    <path className="pgv-site-chip-arrow" d={opened === row ? `M${F.trunkL - 18} ${y + 6}h7l-3.5 5z` : `M${F.trunkL - 16.5} ${y + 4.5}v7l5 -3.5z`} />
                  )}
                </g>
                {row.mine && <rect x={1} y={y - 3} width={F.width - 2} height={ROW_H - 1} rx={4} className="pgv-site-mine-edge" />}
              </g>
            );
          })}
        </svg>
      </div>
      {data.own && (
        <div className="pgv-site-own" data-own="">
          {data.own.name} <span>{data.own.where}</span>
        </div>
      )}
      {opened && (
        <div className="pgv-site-readers" data-readers={opened.key}>
          <div className="pgv-site-readers-head">
            {opened.readers!.length.toLocaleString()} {opened.readers!.length === 1 ? "haplotype reads" : "haplotypes read"} {opened.ref ? `${data.refName ?? "the reference"}'s allele` : "this allele"}
          </div>
          <div className="pgv-site-readers-list">
            {opened.readers!.map((name) => (
              <span key={name}>{name}</span>
            ))}
          </div>
        </div>
      )}
      {data.partial > 0 && <div className="pgv-site-note">{data.partial.toLocaleString()} more reach only one anchor: not counted</div>}
      {hidden > 0 && (
        <div className="pgv-site-bar">
          {kept ? (
            <button type="button" className="pgv-site-switch" onClick={() => setShowAll(true)}>
              show all {rows.length - 1} alleles
            </button>
          ) : (
            <span className="pgv-site-note">{hidden} more alleles: click the mark to see all</span>
          )}
        </div>
      )}
    </div>
  );
}
