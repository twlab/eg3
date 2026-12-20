// Vite replaces this constant for the optional basic distribution. Local
// development, tests and consumers of the source default to full support.
declare const __EG3_BASIC__: boolean;
export const BASIC = typeof __EG3_BASIC__ !== "undefined" && __EG3_BASIC__;

export const dynamicTypes = new Set(["dynamic", "dynamicbed", "dynamichic", "dynamiclongrange", "dbedgraph"]);

export function needsFullBrowser(type?: string) {
  const name = type?.toLowerCase() ?? "";
  return BASIC && (name === "g3d" || dynamicTypes.has(name));
}

// The basic track manager only edits visible rows. Keep the other rows in
// their original slots for sessions reopened in a full browser.
export function restoreHiddenRows<T>(visible: T[], hidden: { track: T; index: number }[]) {
  const result = visible.slice();
  for (const { track, index } of hidden) result.splice(index, 0, track);
  return result;
}
