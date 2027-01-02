// Shared by session imports, graph links and the session API. A saved
// comparison may identify built-in data, but cannot supply a data source.
export const walkLimit = 3200;
const fields = ["graph", "assembly", "position", "lanes", "mode", "layers", "overlay", "site", "cpg", "density", "walk"];
const modes = ["linear", "tube", "variants", "sequence"];
const layers = ["ont", "pacbio", "rna"];

function validDensity(d) {
  if (!d || !["branches", "nodes"].includes(d.metric) ||
      Object.keys(d).some(key => key !== "metric" && key !== "pin")) return false;
  const pin = d.pin;
  return pin == null || (Object.keys(pin).length === 2 && typeof pin.contig === "string" && /^chr(?:[1-9]|1\d|2[0-2]|X|Y|M)$/.test(pin.contig) &&
    Number.isInteger(pin.bin) && pin.bin >= 0 && pin.bin < 2500);
}

function validCpG(pin, locus, lanes) {
  if (!pin || Object.keys(pin).length !== 2 || !Number.isInteger(pin.row) ||
      pin.row < 0 || pin.row >= lanes || locus.end - locus.start > 150_000) return false;
  const { key } = pin;
  if (typeof key === "number") {
    return Number.isSafeInteger(key) && key >= locus.start && key < locus.end - 1;
  }
  if (typeof key !== "string") return false;
  // nativeCpGKeys emits oriented GBZ node IDs and one-based offsets.
  // Adjacent bases either continue the same node or enter the next at 1.
  const pair = /^([1-9]\d{0,15})([+−]):([1-9]\d{0,15})\/([1-9]\d{0,15})([+−]):([1-9]\d{0,15})$/.exec(key);
  if (!pair) return false;
  const [, c, strandC, offsetC, g, strandG, offsetG] = pair;
  if (![2 * Number(c), 2 * Number(g), Number(offsetC), Number(offsetG)].every(Number.isSafeInteger)) return false;
  return c === g ? strandC === strandG && Number(offsetG) === Number(offsetC) + 1 : offsetG === "1";
}

function validWalk(walk, locus) {
  if (!walk || Object.keys(walk).length !== 2) return false;
  const { start, end } = walk;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return false;
  // An insertion requires a flanking base on each side.
  return start === end ? start > locus.start && end < locus.end :
    start >= locus.start && end <= locus.end && start < end && end - start <= walkLimit;
}

export function isComparison(view, assembly) {
  if (!view || typeof view !== "object" || Object.keys(view).some(k => !fields.includes(k)) ||
      view.assembly !== assembly || (assembly !== "hg38" && assembly !== "t2t-chm13-v2.0")) return false;
  const { graph, position, lanes, mode, overlay, site, cpg, density, walk } = view;
  const hprc = graph === "hprc-2.1";
  if (hprc ? assembly !== "hg38" : graph !== "example-1") return false;

  // Canonical display coordinates are one-based. Pins and walk intervals
  // use the zero-based, half-open interval inside the graph panel.
  const region = typeof position === "string" && /^[\w.-]{1,128}:([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(position);
  if (!region) return false;
  const locus = { start: Number(region[1]) - 1, end: Number(region[2]) };
  if (locus.start >= locus.end ||
      !Array.isArray(lanes) || !lanes.length || lanes.length > 2 || new Set(lanes).size !== lanes.length ||
      !lanes.every(l => typeof l === "string" && /^[\w.-]{1,96}#\d{1,10}$/.test(l)) ||
      !(modes.includes(mode) || (hprc && (mode === "walks" || mode === "epigenome"))) ||
      !Array.isArray(view.layers) || view.layers.length > layers.length || new Set(view.layers).size !== view.layers.length ||
      !view.layers.every(k => layers.includes(k)) || (overlay !== undefined && typeof overlay !== "boolean") ||
      (!hprc && (view.layers.length || overlay))) return false;

  return (density === undefined || (hprc && validDensity(density))) &&
    (cpg === undefined || (mode === "epigenome" && !density && validCpG(cpg, locus, lanes.length))) &&
    (site === undefined || (mode === "sequence" && Number.isSafeInteger(site) &&
      site >= 2 * locus.start && site < 2 * locus.end)) &&
    (walk === undefined || (mode === "walks" && !density && validWalk(walk, locus)));
}
