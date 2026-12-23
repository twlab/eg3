import { dsvFormat } from "d3";
import type { HeatMatrix, PlotAnalysis } from "./plotAnalysis";
import { genePlotBins, isPair } from "./plotData";
import { summarizeBins } from "./plotGeometry";

type Cell = string | number | boolean | null;

// Quoting a CSV field does not stop a spreadsheet from evaluating a formula.
// Apply this only to free text. Negative numbers and strand signs stay usable.
function text(value: string) {
  return /^[\t\r\n]|^[\s\p{Cc}]*[-=+@＝＋＠－]/u.test(value) ? "'" + value : value;
}

export function plotTables(analysis: PlotAnalysis, delimiter: "," | "\t"): Record<string, string> {
  const { formatRow } = dsvFormat(delimiter);
  const extension = delimiter === "," ? "csv" : "tsv";
  const result: Record<string, string> = {};
  const lines: string[] = [];
  let length = 0;

  function write(...cells: Cell[]) {
    const line = formatRow(cells.map(cell => cell == null ? "" : String(cell))) + "\n";
    // A short settings file can repeat a long label in thousands of bins.
    length += line.length;
    if (length > 64 * 1024 * 1024) throw new Error("The table is too large. Use fewer regions or shorter labels.");
    lines.push(line);
  }

  const { regions, tracks } = analysis;
  const headers = ["genome", "region_set", "region_id", "region", "chr", "start", "end", "strand"];
  const genome = text(analysis.genome);
  const set = text(analysis.setName);
  const labels = tracks.map(track => text(track.label));
  const regionFields = (i: number) => {
    const { name, chr, start, end, strand } = regions[i];
    return [genome, set, i + 1, text(name), text(chr), start, end, strand === "+" || strand === "-" ? strand : text(strand)];
  };

  if (analysis.kind === "scatter") {
    write(...headers, "x_track", "y_track", "x", "y", "paired", "selected",
      ...(analysis.version === 2 ? ["method", "x_covered_bp", "y_covered_bp"] : []));
    const selected = new Set(analysis.selected);
    // Point indices skip incomplete pairs. Region IDs always count every row.
    let point = 0;
    analysis.means.forEach((mean, i) => {
      const paired = isPair(mean);
      write(...regionFields(i), labels[0], labels[1], mean.x, mean.y, paired, paired && selected.has(point),
        ...(analysis.version === 2 ? [analysis.method, analysis.means[i].xBases, analysis.means[i].yBases] : []));
      if (paired) point++;
    });
  } else {
    const { layout } = analysis;
    write(...headers, "track", "bin", "bin_start", "bin_end", "value", "hidden",
      ...(analysis.version === 2 ? ["method", "covered_bp"] : []),
      ...(layout ? ["display_row", "cluster", "track_id"] : []));
    const hidden = new Set(analysis.hidden);
    const matrices: HeatMatrix[] = [analysis, ...(analysis.comparisons ?? [])];
    // A shared region ID refers to the same interval across all matrices
    // and stays stable even if display order or cluster assignments change.
    const indices = layout?.indices ?? regions.map((_, i) => i);
    indices.forEach((i, display) => {
      const { start, end, strand } = regions[i];
      const fields = regionFields(i);
      // Old analyses reversed unstranded rows. Keep their original bin coordinates.
      const forward = analysis.version === 1 ? strand === "+" : strand !== "-";
      const { lefts, rights, genomicIndex } = genePlotBins(start, end, analysis.dataPoints, forward);
      matrices.forEach(({ values, coveredBases }, t) => {
        const order = layout ? [display + 1, layout.order === "cluster" ? layout.groups[i] : null, t + 1] : [];
        values[i].forEach((value, bin) => {
          const index = genomicIndex(bin);
          write(...fields, labels[t], bin + 1, lefts[index], rights[index], value, hidden.has(i),
            ...(analysis.version === 2 ? [analysis.method, coveredBases![i][bin]] : []), ...order);
        });
      });
    });
  }
  result["values." + extension] = lines.join("");

  if (analysis.kind === "box") {
    lines.length = 0;
    write("bin", "count", "lower_whisker", "q1", "median", "q3", "upper_whisker", "outlier_count");
    const rows = analysis.values.map((values, i) => ({ name: regions[i].name, values }));
    summarizeBins(rows).forEach((box, i) => {
      if (box) write(i + 1, box.count, box.low, box.q1, box.median, box.q3, box.high, box.outliers.length);
      else if (analysis.version === 2) write(i + 1, 0, null, null, null, null, null, 0);
    });
    result["summary." + extension] = lines.join("");
  }
  return result;
}
