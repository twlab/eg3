import { color, format } from "d3";
import { COLORS } from "wuepgg3-track";
import type { PlotProps } from "./plotData";
import { isMeasured, type Pair, type Scale, type summarizeBins } from "./plotGeometry";

type Boxes = ReturnType<typeof summarizeBins>;
export type Chart = {
  data: PlotProps;
  x: Scale;
  y: Scale;
  boxes: Boxes;
  hidden: Set<number>;
  selected: Set<number>;
};

export const valueText = format(".6~g");
export const lineColor = (i: number) => COLORS[i % COLORS.length];
// Hub-provided colors must be plain colors in the standalone SVG as well.
export const ink = (raw: string) => color(raw)?.formatRgb() ?? "#175e97";

export function hoverLabel({ data, x, y, hidden, boxes }: Chart, [px, py]: Pair) {
  if (data.kind === "scatter") {
    let distance = Math.max(12, data.size / 2 + 3);
    let label = "";
    for (const p of data.points) {
      const d = Math.hypot(px - x(p.x), py - y(p.y));
      if (d > distance) continue;
      distance = d;
      label = `${p.name}\nX  ${valueText(p.x)}\nY  ${valueText(p.y)}`;
      if (p.xBases !== undefined && p.yBases !== undefined) {
        label += p.xBases === p.yBases
          ? `\nCovered  ${p.xBases} bp per track`
          : `\nCovered  X ${p.xBases} bp · Y ${p.yBases} bp`;
      }
    }
    return label;
  }
  const bin = Math.round(x.invert(px));
  if (data.kind === "box") {
    const s = boxes[bin - 1];
    if (!s) return s === null ? `Bin ${bin} · No coverage` : "";
    const outlier = s.outliers.find((v) => Math.abs(y(v) - py) <= 5);
    return [
      `Bin ${bin} · n = ${s.count}`,
      ...(outlier === undefined ? [] : [`Outlier  ${valueText(outlier)}`]),
      `Upper whisker  ${valueText(s.high)}`,
      `Q3  ${valueText(s.q3)}`,
      `Median  ${valueText(s.median)}`,
      `Q1  ${valueText(s.q1)}`,
      `Lower whisker  ${valueText(s.low)}`,
    ].join("\n");
  }

  let index = Math.round(y.invert(py));
  if (data.kind === "line") {
    let distance = Infinity;
    let missing = 0;
    data.rows.forEach((row, i) => {
      if (hidden.has(i)) return;
      const v = row.values[bin - 1];
      if (v === null) missing++;
      if (!isMeasured(v)) return;
      const d = Math.abs(y(v) - py);
      if (d < distance) {
        index = i;
        distance = d;
      }
    });
    if (distance === Infinity) return missing ? `Bin ${bin} · No coverage` : "";
  }
  const row = data.rows[index];
  const v = row?.values[bin - 1];
  if (v === null) return `${row.name}\nBin ${bin} · No coverage`;
  if (!isMeasured(v)) return "";
  const bases = row.coveredBases?.[bin - 1];
  return `${row.name}\nBin ${bin} · ${valueText(v)}` + (bases === undefined ? "" : `\nCovered  ${bases} bp`);
}
