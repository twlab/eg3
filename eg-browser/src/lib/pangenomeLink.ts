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
  // Only a single view snapshot can carry an optional v2 attachment.
  // Never combine it with a hub, online session token or assembly request.
  const snapshot = query.size === 1 && query.get("blob") && hash.startsWith(graphPrefix + "2.");
  if (!snapshot && (query.size !== 2 || !query.get("genome") || !query.get("position"))) return;
  pending = hash.length <= graphLinkLimit ? hash.slice(graphPrefix.length) : "";
}

export const hasPangenomeLink = () => pending !== undefined;

export function takePangenomeLink() {
  const value = pending;
  pending = undefined;
  return value;
}
