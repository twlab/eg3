import { axisOf, flipRun, layOut } from "../gbz/pointer";
import type { JsonPath, SubgraphJson } from "../gbz/subgraph";

export interface Span {
  start: number;
  end: number;
}

interface Step extends Span {
  node: string;
  reverse: boolean;
}

export interface Change extends Span {
  kind: "substitution" | "insertion" | "deletion" | "replacement";
  ref: string;
  alt: string;
}

export interface Lane {
  label: string;
  color: number;
  contig?: string;
  range?: Span;
  partial?: boolean;
  blocks: (Span & { reverse: boolean })[];
  changes: Change[];
}

const complement: Record<string, string> = { A: "T", T: "A", C: "G", G: "C", N: "N" };
export const bases = (seq: string, reverse: boolean) =>
  reverse ? Array.from(seq, letter => complement[letter] ?? "N").reverse().join("") : seq;

// The two walks can spell the same bases with different nodes. As in
// IntegratePb's alignment.ts, trim the shared ends before classifying a bubble.
function difference(at: number, ref: string, alt: string): Change | undefined {
  if (ref === alt) return;
  const shorter = Math.min(ref.length, alt.length);
  let prefix = 0, suffix = 0;
  while (prefix < shorter && ref[prefix] === alt[prefix]) prefix++;
  while (suffix < shorter - prefix && ref[ref.length - 1 - suffix] === alt[alt.length - 1 - suffix]) suffix++;
  ref = ref.slice(prefix, ref.length - suffix);
  alt = alt.slice(prefix, alt.length - suffix);
  const kind = !ref ? "insertion" : !alt ? "deletion"
    : ref.length === alt.length ? "substitution" : "replacement";
  return { kind, ref, alt, start: at + prefix, end: at + prefix + ref.length };
}

const overlaps = (region: Span, start: number, end: number) =>
  start === end ? region.start <= start && start < region.end
    : region.start < end && region.end > start;

function extend(lane: Lane, start: number, end: number) {
  if (!lane.range) lane.range = { start, end };
  else {
    lane.range.start = Math.min(lane.range.start, start);
    lane.range.end = Math.max(lane.range.end, end);
  }
}

// Keep the full path identity. A graph can have multiple references under
// one sample and alternate contigs need not have the reference contig's name.
const keyOf = (p: JsonPath) => p.sample != null && p.haplotype != null
  ? p.sample + "#" + p.haplotype : undefined;

// The optional sequence view needs the actual oriented walk for each pass.
// Keep the first native offset before clipping or merging display blocks.
export interface WalkPiece extends Span {
  sequence: string;
  first?: number;
  reverse: boolean;
  change?: Change;
}

export function project(graph: SubgraphJson, view: Span, reference: string, haplotypes: string[],
    trace?: (lane: Lane, piece: WalkPiece) => void): Lane[] {
  const ref = graph.paths.find(path => path.is_reference);
  if (!ref?.interval || !ref.contig || reference !== keyOf(ref) + "#" + ref.contig) return [];
  const sequence = (id: string) => graph.nodes[id] ?? graph.beyond?.nodes[id] ?? "";
  const steps = ref.path.map(step => ({ id: step.id, reverse: step.is_reverse }));
  const pos = [ref.interval.start];
  for (const step of steps) pos.push(pos[pos.length - 1] + sequence(step.id).length);
  if (pos[pos.length - 1] !== ref.interval.end) return [];
  const axis = axisOf(steps, pos, id => graph.referenceAt?.[id]);
  const clipped = { start: Math.max(view.start, ref.interval.start), end: Math.min(view.end, ref.interval.end) };
  if (clipped.start >= clipped.end) return [];
  const rows: Lane[] = [{
    label: keyOf(ref)!, color: 0, contig: ref.contig, range: clipped,
    blocks: [{ ...clipped, reverse: false }], changes: [],
  }];

  if (trace) steps.forEach((step, i) => {
    if (overlaps(view, pos[i], pos[i + 1])) trace(rows[0], {
      start: pos[i], end: pos[i + 1], sequence: bases(sequence(step.id), step.reverse),
      first: pos[i], reverse: false,
    });
  });

  for (const [index, label] of haplotypes.entries()) {
    const color = index + 1;
    const initial = rows.length;
    for (const path of graph.paths) {
      if (path.is_reference || keyOf(path) !== label || !path.interval) continue;
      // The reader returns steps **in path order**, even for an occurrence
      // recovered by walking backwards. Project each pass independently.
      let offset = path.interval.start;
      let todo: Step[] = path.path.map(step => {
        const start = offset;
        offset += sequence(step.id).length;
        return { node: step.id, reverse: step.is_reverse, start, end: offset };
      });
      if (offset !== path.interval.end) continue;
      while (todo.length) {
        const lane: Lane = { label, color, contig: path.contig, blocks: [], changes: [] };
        const placed = layOut(axis, todo, 0, steps.length, true);
        const draw = (pieces: typeof placed.pieces, reverse: boolean) => {
          for (const piece of pieces) {
            if (piece.kind === "inverted") {
              draw(layOut(axis, flipRun(piece.steps), ...piece.ref, false).pieces, true);
              continue;
            }
            const [from, to] = piece.kind === "anchor" ? [piece.k, piece.k + 1] : piece.ref;
            const start = pos[from], end = pos[to];
            if (!overlaps(view, start, end)) continue;
            const left = Math.max(view.start, start), right = Math.min(view.end, end);
            const own = piece.kind === "anchor" ? [piece.step] : piece.pending;
            if (own.length) {
              // Trim the query's context in its own strand. A replacement
              // of unequal lengths has no unique interior base mapping.
              const lo = reverse ? own[own.length - 1].start : own[0].start;
              const hi = reverse ? own[0].end : own[own.length - 1].end;
              if (hi - lo === end - start) {
                extend(lane, lo + (reverse ? end - right : left - start), hi - (reverse ? left - start : end - right));
              } else if (left === start && right === end) {
                extend(lane, lo, hi);
              } else {
                lane.partial = true;
              }
            }
            const first = !own.length ? undefined : reverse ? own[0].end - 1 : own[0].start;
            if (piece.kind === "bubble") {
              const refSeq = steps.slice(from, to).map(s => bases(sequence(s.id), s.reverse)).join("");
              const altSeq = own.map(s => bases(sequence(s.node), s.reverse)).join("");
              const change = difference(start, refSeq, altSeq);
              if (change && overlaps(view, change.start, change.end)) lane.changes.push(change);
              trace?.(lane, { start, end, first, reverse, sequence: altSeq, change });
            } else if (trace) {
              const step = piece.step;
              trace(lane, { start, end, first, reverse, sequence: bases(sequence(step.node), step.reverse) });
            }
            if (right > left) {
              const last = lane.blocks[lane.blocks.length - 1];
              if (last && last.end === left && last.reverse === reverse) last.end = right;
              else lane.blocks.push({ start: left, end: right, reverse });
            }
          }
        };
        draw(placed.pieces, false);
        if (lane.blocks.length || lane.changes.length) rows.push(lane);
        if (!placed.rest || placed.rest.length === todo.length) break;
        todo = placed.rest;
      }
    }
    if (initial === rows.length) rows.push({ label, color, blocks: [], changes: [] });
  }
  return rows;
}
