interface Legend {
  label: string;
  chromosome?: string;
  subLabels: { text: string; color?: string }[];
  width: number;
  height: number;
  fontSize: number;
  color: string;
}

// Produce native SVG text baselines. The caller reserves space for the axis
// and supplies the same font metrics that will be used to draw the figure.
export function layoutLabels(legend: Legend, measure: (text: string, size: number) => number) {
  const { width, fontSize, color } = legend;
  const lines: { text: string; color: string; size: number; y: number }[] = [];
  let top = 0;

  function wrap(label: string, size: number, fill: string) {
    function add(text: string) {
      lines.push({ text, color: fill, size, y: top + size });
      top += Math.ceil(size * 1.25);
    }
    let line = "";
    for (const word of label.match(/\S+/g) ?? []) {
      const next = line ? line + " " + word : word;
      if (measure(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) {
        add(line);
        if (measure(word, size) <= width) {
          line = word;
          continue;
        }
      }
      line = "";
      // Keep accessions and other unbroken identifiers in full. Iterate by
      // code point so splitting a long string cannot split a surrogate pair.
      for (const char of word) {
        if (line && measure(line + char, size) > width) {
          add(line);
          line = "";
        }
        line += char;
      }
    }
    if (line) add(line);
  }

  wrap(legend.label, fontSize, color);
  const firstDetail = lines.length;
  const detailSize = Math.min(fontSize, Math.max(9, fontSize - 1));
  if (legend.chromosome) wrap(legend.chromosome, detailSize, color);
  for (const sub of legend.subLabels) wrap(sub.text, detailSize, sub.color || color);

  // Keep details against the lower edge of tall plots. Give short rows
  // enough room for the entire legend without overlapping the next track.
  const height = Math.max(legend.height, top);
  for (let i = firstDetail; i < lines.length; i++) lines[i].y += height - top;
  return { height, lines };
}
