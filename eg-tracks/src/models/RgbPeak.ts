// Only return validated colors. BED column 9 may contain R,G,B or the
// equivalent packed 24-bit integer. A lone 0 is the BED placeholder.
function peakColor(value = "") {
  const color = value.trim();
  if (/^\d{1,8}$/.test(color)) {
    const packed = Number(color);
    if (packed > 0 && packed <= 0xffffff) {
      return `rgb(${packed >> 16},${(packed >> 8) & 255},${packed & 255})`;
    }
  } else if (/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(color)) {
    const channels = color.split(",").map(Number);
    if (channels.every(n => n <= 255)) return `rgb(${channels.join(",")})`;
  }
  return "blue";
}

// GMOD has decoded the first three BED fields. Keep its zero-based, half-open
// interval and ignore custom autoSql fields beyond the standard BED columns.
export function rgbPeak(
  { start, end, rest }: { start: number; end: number; rest?: string },
  definedFields: number,
) {
  const [name, rawScore, strand, , , itemRgb] = (rest ?? "").split("\t", 6);
  const score = Number(rawScore);
  return {
    start, end, name,
    score: Number.isFinite(score) && score > 0 ? score : 0,
    strand: definedFields >= 6 && (strand === "+" || strand === "-") ? strand : ".",
    color: peakColor(definedFields >= 9 ? itemRgb : undefined),
  };
}
