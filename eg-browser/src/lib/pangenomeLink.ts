// A graph link uses the ordinary Browser locus plus a one-use fragment.
// Only the lazy Full panel needs to decode the settings and optional tracks.
export const graphPrefix = "#pangenome=";
export const graphLinkLimit = 8192;
let pending: string | undefined;

export function capturePangenomeLink() {
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith(graphPrefix)) return;
  window.history.replaceState(window.history.state, "", pathname + search);
  const query = new URLSearchParams(search);
  // Never mix this request with session, assembly or data hub links.
  if (query.size !== 2 || !query.get("genome") || !query.get("position")) return;
  pending = hash.length <= graphLinkLimit ? hash.slice(graphPrefix.length) : "";
}

export const hasPangenomeLink = () => pending !== undefined;

export function takePangenomeLink() {
  const value = pending;
  pending = undefined;
  return value;
}
