// Shared with the track preview so it can identify Tabix indexes without loading file readers.
export const BED_OR_TABIX: ReadonlySet<string> = new Set([
  "bed",
  "bedcolor",
  "hammock",
  "pairwise",
  "snv",
  "snv2",
  "omero4dn",
  "omeroidr",
  "bedgraph",
  "qbed",
  "dbedgraph",
  "modbed",
  "refbed",
  "matplot",
  "categorical",
  "longrange",
  "longrangecolor",
  "methylc",
  "genomealign",
]);

// GMOD can select a bigWig summary when the reduction level is at most
// 2 / scale. At this scale no positive integer reduction qualifies.
export const originalBigWigRecords = { scale: 1000 };

// Reject if the wrapped promise doesn't settle within `ms` milliseconds.
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: any;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Request timed out after ${ms / 1000} seconds. `)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Inline workers run from a blob URL. They inherit the site's origin, but
// fetch cannot resolve a path like /browser/hg19/track.gz against blob:.
export function resolveTrackUrl(url: string) {
  const origin = globalThis.location?.origin;
  return typeof url === "string" && url.startsWith("/") && origin && origin !== "null"
    ? new URL(url, origin).href
    : url;
}
