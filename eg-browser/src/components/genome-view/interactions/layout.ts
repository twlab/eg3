import type { Contact, Locus, Pair, Segment } from "@/lib/interactionData";

export type Span = { start: number; end: number };
export type Sector = Span & { chr: string; segment?: Segment };
export type Band = { from: Span; to: Span; a: string; b: string; value: number; contact?: Contact };
export type Diagram = { sectors: Sector[]; bands: Band[] };
const TURN = Math.PI * 2;

function sectorsFor(weights: Map<string, number>) {
  const sectors: Sector[] = [];
  const gap = Math.min(0.035, 1 / weights.size);
  const total = Array.from(weights.values()).reduce((sum, value) => sum + value, 0);
  const scale = (TURN - gap * weights.size) / total;
  let start = gap / 2;
  for (const [chr, value] of weights) {
    const end = start + value * scale;
    sectors.push({ chr, start, end });
    start = end + gap;
  }
  return sectors;
}

// Allocate only observed pairs. A diagonal contributes its value once and
// occupies one uninterrupted part of its chromosome.
export function chordDiagram(pairs: Pair[], metric: "count" | "score"): Diagram {
  const weights = new Map<string, number>();
  for (const { a, b, [metric]: value } of pairs) {
    if (!value) continue;
    weights.set(a, (weights.get(a) ?? 0) + Math.abs(value));
    if (a !== b) weights.set(b, (weights.get(b) ?? 0) + Math.abs(value));
  }
  const sorted = new Map([...weights].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })));
  const sectors = sectorsFor(sorted);
  const positions = new Map(sectors.map(s => [s.chr, {
    next: s.start, unit: (s.end - s.start) / weights.get(s.chr)!,
  }]));
  const take = (chr: string, amount: number) => {
    const pos = positions.get(chr)!;
    const start = pos.next;
    pos.next += pos.unit * amount;
    return { start, end: pos.next };
  };
  const bands: Band[] = [];
  for (const { a, b, [metric]: value } of pairs) {
    if (!value) continue;
    const from = take(a, Math.abs(value));
    const to = a === b ? from : take(b, Math.abs(value));
    bands.push({ a, b, value, from, to });
  }
  return { sectors, bands };
}

export function circletDiagram(contacts: Contact[], segments: Segment[], flank: number, limit: number): Diagram {
  const gap = segments.length === 1 ? 0.16 : Math.min(0.026, 1 / segments.length);
  const total = segments.reduce((sum, s) => sum + s.end - s.start, 0);
  const scale = (TURN - gap * segments.length) / total;
  const index = new Map<string, Sector[]>();
  let start = gap / 2;
  const sectors = segments.map(segment => {
    const { chr } = segment;
    const end = start + (segment.end - segment.start) * scale;
    const sector = { chr, start, end, segment };
    if (!index.has(chr)) index.set(chr, []);
    index.get(chr)!.push(sector);
    start = end + gap;
    return sector;
  });

  function project(locus: Locus) {
    for (const sector of index.get(locus.chr) ?? []) {
      const s = sector.segment!;
      if (s.start >= locus.end || locus.start >= s.end) continue;
      const left = Math.max(0, locus.start - s.start - flank);
      const right = Math.min(s.end - s.start, locus.end - s.start + flank);
      return s.reverse
        ? { start: sector.end - scale * right, end: sector.end - scale * left }
        : { start: sector.start + scale * left, end: sector.start + scale * right };
    }
  }

  // Rank by magnitude so strong negative correlations remain visible. Paint
  // the strongest last. Repeated display segments never multiply a contact.
  const ranked = [...contacts].sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  const bands: Band[] = [];
  for (const contact of ranked) {
    if (bands.length >= limit) break;
    const from = project(contact.locus1);
    const to = project(contact.locus2);
    if (from && to) bands.push({
      contact, from, to, a: contact.locus1.chr, b: contact.locus2.chr, value: contact.score,
    });
  }
  return { sectors, bands: bands.reverse() };
}

export function point(angle: number, r: number) {
  return [r * Math.sin(angle), -r * Math.cos(angle)];
}

const arc = (angle: number, r: number, sweep: number, span: number) =>
  `A${r},${r} 0 ${span > Math.PI ? 1 : 0} ${sweep} ${point(angle, r)}`;

export function sectorPath({ start, end }: Span) {
  return `M${point(start, 192)}${arc(end, 192, 1, end - start)}L${point(end, 181)}${arc(start, 181, 0, end - start)}Z`;
}

export function ribbonPath({ from, to }: Band) {
  const r = 177;
  const path = `M${point(from.start, r)}${arc(from.end, r, 1, from.end - from.start)}`;
  const target = from === to ? "" : `Q0,0 ${point(to.start, r)}${arc(to.end, r, 1, to.end - to.start)}`;
  return path + target + `Q0,0 ${point(from.start, r)}Z`;
}

export function curvePath({ from, to }: Band) {
  const start = (from.start + from.end) / 2;
  const end = (to.start + to.end) / 2;
  const first = point(start, 177);
  const last = point(end, 177);
  if (Math.abs(start - end) < 0.001) {
    return `M${first}C${point(start - 0.045, 151)} ${point(end + 0.045, 151)} ${last}`;
  }
  // Short contacts stay near the rim, longer ones reach into the middle.
  const offset = Math.min(Math.abs(start - end), TURN - Math.abs(start - end));
  const radius = 177 * Math.max(0, 1 - 1.1 * offset);
  return `M${first}C${point(start, radius)} ${point(end, radius)} ${last}`;
}
