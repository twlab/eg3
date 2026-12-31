const svg = "http://www.w3.org/2000/svg";
const geometry = new Map<string, string[]>([
  ["g", ["transform"]],
  ["path", ["d"]],
  ["rect", ["x", "y", "width", "height", "rx", "ry"]],
  ["circle", ["cx", "cy", "r"]],
  ["text", ["x", "y", "text-anchor"]],
]);

// Only solid chart paints belong in a standalone figure. Never follow a
// stylesheet's paint server or keep references to the live document.
function paint(value: string) {
  return /^rgba?\([\d.,% ]+\)$/.test(value) ? value : "none";
}

// Rebuild the chart primitives, excluding pointer hit areas, hover lines,
// titles and any other interactive markup. Resolve inherited paint on leaves
// but retain group opacity on the group so overlapping marks blend once.
export function plotVectors(source: SVGSVGElement, x: number, y: number, width: number, height: number): SVGSVGElement {
  const plot = document.createElementNS(svg, "svg");
  const box = source.viewBox.baseVal;
  if (!(box.width > 0 && box.height > 0)) throw new Error("The plot has no drawable area.");
  for (const [key, value] of Object.entries({ x, y, width, height })) plot.setAttribute(key, String(value));
  plot.setAttribute("viewBox", source.getAttribute("viewBox")!);
  plot.setAttribute("preserveAspectRatio", "none");
  plot.setAttribute("overflow", "hidden");

  function draw(parent: Element, node: Element) {
    const tag = node.localName;
    const keys = geometry.get(tag);
    if (!keys || node.getAttribute("fill") === "transparent") return;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return;
    const mark = document.createElementNS(svg, tag);
    for (const key of keys) {
      const value = node.getAttribute(key);
      if (value !== null) mark.setAttribute(key, value);
    }
    if (style.opacity !== "1") mark.setAttribute("opacity", style.opacity);
    if (tag === "g") {
      for (const child of node.children) draw(mark, child);
      if (!mark.childElementCount) return;
    } else {
      const fill = paint(style.fill);
      const stroke = paint(style.stroke);
      if (fill === "none" && stroke === "none") return;
      mark.setAttribute("fill", fill);
      mark.setAttribute("stroke", stroke);
      if (style.fillOpacity !== "1") mark.setAttribute("fill-opacity", style.fillOpacity);
      if (stroke !== "none") {
        // The figure has its own fixed plot area. Scale its strokes with
        // the page, including when the PNG canvas is two to four times larger.
        for (const key of ["stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-opacity"]) {
          const value = style.getPropertyValue(key);
          if (value && value !== "none") mark.setAttribute(key, value);
        }
      }
      if (tag === "text") {
        const text = (node.textContent ?? "").replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
        mark.textContent = text;
        mark.setAttribute("font-family", "Arial, sans-serif");
        mark.setAttribute("font-size", style.fontSize);
        mark.setAttribute("font-weight", style.fontWeight);
        // Scale interval labels about their anchor, keeping the space reserved
        // for them by IntervalTrack when the export is narrower than the panel.
        const center = Number(node.getAttribute("x"));
        const room = (text.length * 8 + 8) / Math.max(1, (node as SVGTextElement).getComputedTextLength());
        const factor = Math.min(room, (height / box.height) / (width / box.width));
        mark.setAttribute("transform", `translate(${center} 0) scale(${factor} 1) translate(${-center} 0)`);
      }
    }
    parent.append(mark);
  }
  for (const child of source.children) draw(plot, child);
  return plot;
}
