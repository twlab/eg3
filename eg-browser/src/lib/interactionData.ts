import type DisplayedRegionModel from "wuepgg3-track/src/models/DisplayedRegionModel";

export type Locus = { chr: string; start: number; end: number };
export type Segment = Locus & { reverse?: boolean };
export type Contact = { locus1: Locus; locus2: Locus; score: number; name?: string; color?: string };
export type Pair = { a: string; b: string; count: number; score: number };

// The track spans a preloaded region. Project only the visible pixel window
// into its navigation context, preserving repeated features and strand.
export function visibleSegments(
  region: DisplayedRegionModel, width: number, window: { start: number; end: number },
): Segment[] {
  if (!(width > 0) || ![width, window.start, window.end].every(Number.isFinite)) return [];
  const bounds = region.getContextCoordinates();
  const nav = region.getNavigationContext();
  const basesPerPixel = region.getWidth() / width;
  const start = Math.max(0, bounds.start, bounds.start + Math.round(window.start * basesPerPixel));
  const end = Math.min(nav.getTotalBases(), bounds.end, bounds.start + Math.round(window.end * basesPerPixel));
  if (end <= start) return [];
  return nav.getFeaturesInInterval(start, end, false).map(part => {
    const { chr, start, end } = part.getLocus();
    return part.feature.getIsReverseStrand() ? { chr, start, end, reverse: true } : { chr, start, end };
  });
}

function validLocus(locus: Locus) {
  return typeof locus?.chr === "string" && locus.chr.trim() !== "" &&
    Number.isSafeInteger(locus.start) && Number.isSafeInteger(locus.end) &&
    locus.start >= 0 && locus.end > locus.start;
}

// Merge only for membership tests. A contact that overlaps several copies
// of a region contributes one observation to the chromosome totals.
function intervalIndex(segments: readonly Segment[]) {
  const byChr = new Map<string, Locus[]>();
  for (const segment of [...segments].sort((a, b) => a.start - b.start)) {
    const { chr, start, end } = segment;
    const intervals = byChr.get(chr);
    if (!intervals) {
      byChr.set(chr, [{ chr, start, end }]);
    } else {
      const last = intervals[intervals.length - 1];
      if (start <= last.end) last.end = Math.max(last.end, end);
      else intervals.push({ chr, start, end });
    }
  }
  return byChr;
}

function overlaps(locus: Locus, index: Map<string, Locus[]>) {
  const spans = index.get(locus.chr);
  if (!spans) return false;
  let low = 0, high = spans.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (spans[mid].end <= locus.start) low = mid + 1;
    else high = mid;
  }
  return low < spans.length && spans[low].start < locus.end;
}

// The longrange format stores each connection from both ends. Cancel one
// matching reverse row at a time so independent observations survive.
function isMirror({ locus1, locus2, score, name, color }: Contact, outstanding: Map<string, number>) {
  const a = `${locus1.chr}:${locus1.start}-${locus1.end}`;
  const b = `${locus2.chr}:${locus2.start}-${locus2.end}`;
  // Two named links can share endpoints and score but describe different features.
  const key = JSON.stringify([a <= b ? a : b, a <= b ? b : a, score, name, color]);
  const balance = outstanding.get(key) ?? 0;
  // For a self-link both index rows look identical. Pair consecutive copies.
  const direction = a > b || (a === b && balance === 1) ? -1 : 1;
  const next = balance + direction;
  if (next === 0) outstanding.delete(key);
  else outstanding.set(key, next);
  return balance * direction < 0;
}

export function selectContacts(
  data: readonly Contact[], type: string, segments: readonly Segment[],
  scope: "both" | "either" | "chromosomes" | "all",
): Contact[] {
  const index = intervalIndex(scope === "all" ? [] : segments);
  const outstanding = ["longrange", "longrangecolor"].includes(type.toLowerCase()) ? new Map<string, number>() : null;
  return data.filter(contact => {
    if (!Number.isFinite(contact?.score)) return false;
    const { locus1, locus2 } = contact;
    if (!validLocus(locus1) || !validLocus(locus2)) return false;
    if (scope === "both" && !(overlaps(locus1, index) && overlaps(locus2, index))) return false;
    if (scope === "either" && !(overlaps(locus1, index) || overlaps(locus2, index))) return false;
    if (scope === "chromosomes" && !(index.has(locus1.chr) && index.has(locus2.chr))) return false;
    return !outstanding || !isMirror(contact, outstanding);
  });
}

const natural = new Intl.Collator("en", { numeric: true });
function compareChromosomes(a: string, b: string) {
  // Numeric collation can consider two distinct names equal (chr02, chr2).
  return natural.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

export function chromosomePairs(contacts: readonly Contact[]): Pair[] {
  const rows = new Map<string, Map<string, Pair>>();
  const pairs: Pair[] = [];
  for (const { locus1, locus2, score } of contacts) {
    let a = locus1.chr, b = locus2.chr;
    if (a !== b && compareChromosomes(a, b) > 0) [a, b] = [b, a];
    let row = rows.get(a);
    if (!row) {
      row = new Map();
      rows.set(a, row);
    }
    let pair = row.get(b);
    if (!pair) {
      pair = { a, b, count: 0, score: 0 };
      row.set(b, pair);
      pairs.push(pair);
    }
    pair.count++;
    pair.score += score;
  }
  return pairs.sort((x, y) => compareChromosomes(x.a, y.a) || compareChromosomes(x.b, y.b));
}
