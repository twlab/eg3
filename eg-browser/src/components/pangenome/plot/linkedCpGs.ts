import type { ProfileMap } from "./profileProjection";
import type { Span } from "./projection";

// A reference key identifies the first base of a projected two-base window.
// A graph key identifies both oriented bases of a native-only CG. These
// namespaces never overlap, even if their plotted midpoints coincide.
type Key = number | string;
export interface CpGCursor { row: number; index: number }

export function indexCpGs(map: ProfileMap, view: Span, nativeKeys: Map<number, string>, scores: Map<number, number>) {
  const { range, reverse } = map;
  const data = map.sites.map(site => {
    const { c, ref } = site;
    const fraction = c === undefined ? (ref! - view.start + 1) / (view.end - view.start)
      : (reverse ? range.end - c - 1 : c - range.start + 1) / (range.end - range.start);
    return {
      site, at: fraction * 1000,
      key: ref ?? (c === undefined ? undefined : nativeKeys.get(c)),
      score: c === undefined ? undefined : scores.get(c),
    };
  }).sort((a, b) => a.at - b.at);
  const byKey = new Map<Key, number | undefined>();
  data.forEach(({ key }, i) => {
    if (key !== undefined) byKey.set(key, byKey.has(key) ? undefined : i);
  });
  return { data, byKey };
}

export type CpGIndex = ReturnType<typeof indexCpGs>;

export function linkedIndices(rows: (CpGIndex | undefined)[], cursor?: CpGCursor) {
  const source = cursor && rows[cursor.row];
  const key = source && source.data[cursor.index]?.key;
  return rows.map((row, i) => {
    if (cursor?.row === i) return cursor.index;
    if (key !== undefined && source?.byKey.get(key) !== undefined) return row?.byKey.get(key);
  });
}

// Keep the order fixed when the pointer switches rows. Round only after
// subtraction, suppressing a sign if the displayed difference rounds to 0.
export function methylationDifference(first?: number, second?: number) {
  if (first === undefined || second === undefined) return;
  return (first - second).toLocaleString("en-US", { maximumFractionDigits: 2, signDisplay: "exceptZero" }) + " pp";
}
