import type { HeatLayout, PlotAnalysis } from "./plotAnalysis";
import type { GenePlotData } from "./plotData";
import { valueText } from "./plotLabels";

export function inputLayout(regions: PlotAnalysis["regions"], k = 3): HeatLayout {
  return { order: "original", k, indices: regions.map((_, i) => i), groups: regions.map(() => 0) };
}

// Region IDs in saved files never change. The SVG y scale counts up from
// the bottom, so reverse the display permutation once for every panel.
export function heatPanels(analysis: PlotAnalysis, layout?: HeatLayout) {
  if (analysis.kind !== "heatmap") return [];
  const indices = layout ? [...layout.indices].reverse() : analysis.regions.map((_, i) => i);
  const primary = { values: analysis.values, coveredBases: analysis.version === 2 ? analysis.coveredBases : undefined };
  return [primary, ...(analysis.comparisons ?? [])].map((matrix, i) => ({
    label: analysis.tracks[i].label,
    rows: indices.map(index => ({
      name: analysis.regions[index].name,
      values: matrix.values[index],
      coveredBases: matrix.coveredBases?.[index],
      group: layout?.groups[index] ?? 0,
    })),
  }));
}

export function heatRange(panels: GenePlotData[]) {
  let low = 0, high = 0, missing = false;
  for (const panel of panels) {
    for (const { values } of panel.rows) {
      for (const v of values) {
        if (v === null) missing = true;
        else {
          low = Math.min(low, v);
          high = Math.max(high, v);
        }
      }
    }
  }
  return { domain: [low, high] as [number, number], missing };
}

export function heatLabel(panels: ReturnType<typeof heatPanels>, index: number, bin: number) {
  const row = panels[0]?.rows[index];
  if (!row || row.values[bin - 1] === undefined) return "";
  const lines = [row.name + " · Bin " + bin + (row.group ? " · C" + row.group : "")];
  for (const { rows, label } of panels) {
    const v = rows[index].values[bin - 1];
    const bases = rows[index].coveredBases?.[bin - 1];
    lines.push(label + "  " + (v === null ? "No coverage" : valueText(v)) +
      (bases === undefined ? "" : " · " + bases + " bp"));
  }
  return lines.join("\n");
}

export function clusterBands(rows: { group: number }[]) {
  const bands: { group: number; start: number; end: number }[] = [];
  rows.forEach(({ group }, i) => {
    const last = bands.at(-1);
    if (last?.group === group) last.end = i + 1;
    else bands.push({ group, start: i, end: i + 1 });
  });
  return bands;
}

// Keep sample and replicate suffixes visible when neighboring tracks have
// long, similar names. Each panel title can occupy two lines.
export function heatTitle(label: string, limit: number) {
  if (label.length <= limit) return [label];
  const space = label.lastIndexOf(" ", limit);
  const split = space > 0 && label.length - space - 1 <= limit ? space : limit;
  const rest = label.slice(split).trim();
  return [label.slice(0, split), rest.length > limit ? "…" + rest.slice(1 - limit) : rest];
}
