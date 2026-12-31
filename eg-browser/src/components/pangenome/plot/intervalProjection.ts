import type { ProfileMap } from "./profileProjection";
import type { Span } from "./projection";

export interface DonorInterval extends Span {
  name: string;
  score?: number;
  strand?: "+" | "-";
}

export interface IntervalFeature {
  record: DonorInterval;
  parts: Span[];
  strand?: "+" | "-";
}

// BED features may nest or overlap, so one long feature must not advance
// the ribbon cursor past the start of the next one.
function firstRibbon(ribbons: ProfileMap["ribbons"], start: number) {
  let lo = 0, hi = ribbons.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ribbons[mid].right <= start) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function projectIntervals(records: DonorInterval[], { range, reverse, ribbons }: ProfileMap,
    view: Span, native: boolean): IntervalFeature[] {
  const features: IntervalFeature[] = [];
  let count = 0;
  function add(parts: Span[], start: number, end: number) {
    if (start >= end) return;
    if (++count > 50000) throw new Error("Too many interval fragments to display. Zoom in to a shorter region.");
    parts.push({ start, end });
  }
  for (const record of records) {
    const start = Math.max(range.start, record.start);
    const end = Math.min(range.end, record.end);
    if (start >= end) continue;
    const left = reverse ? range.end - end : start - range.start;
    const right = reverse ? range.end - start : end - range.start;
    const parts: Span[] = [];
    if (native) {
      add(parts, left, right);
    } else {
      // Keep adjacent pieces distinct when a donor insertion separates them.
      for (let i = firstRibbon(ribbons, left); i < ribbons.length && ribbons[i].left < right; i++) {
        const ribbon = ribbons[i];
        const offset = view.start + ribbon.start - ribbon.left;
        const from = offset + Math.max(left, ribbon.left);
        const to = Math.min(view.end, offset + Math.min(right, ribbon.right));
        add(parts, from, to);
      }
    }
    if (!parts.length) continue;
    const strand = !reverse || !record.strand ? record.strand : record.strand === "+" ? "-" : "+";
    features.push({ record, parts, strand });
  }
  return features;
}

// Reserve the whole span in one lane, including any gap between parts.
// Repack when the pixel width changes so neighboring features remain distinct.
export function layoutIntervals(features: IntervalFeature[], axis: Span, pixels: number, maxRows: number) {
  const rows: IntervalFeature[][] = [];
  if (pixels <= 0 || axis.end <= axis.start) return { rows, hidden: features.length };
  const gap = 3 * (axis.end - axis.start) / pixels;
  const ends: number[] = [];
  let hidden = 0;
  const sorted = features.slice().sort((a, b) => a.parts[0].start - b.parts[0].start);
  for (const feature of sorted) {
    let lane = 0;
    while (lane < ends.length && feature.parts[0].start - ends[lane] < gap) lane++;
    if (lane >= maxRows) {
      hidden++;
      continue;
    }
    if (!rows[lane]) rows[lane] = [];
    rows[lane].push(feature);
    ends[lane] = feature.parts[feature.parts.length - 1].end;
  }
  return { rows, hidden };
}
