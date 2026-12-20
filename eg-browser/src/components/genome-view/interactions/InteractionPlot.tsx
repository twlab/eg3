import { memo, type RefObject } from "react";
import type { Locus, Pair } from "@/lib/interactionData";
import { curvePath, point, ribbonPath, sectorPath, type Diagram, type Sector } from "./layout";

export const number = (value: number) => value.toLocaleString("en-US", Number.isInteger(value) ? {} : { maximumSignificantDigits: 6 });
export const rangeText = (s: Locus) => `${s.chr}:${s.start + 1}-${s.end}`;
const negative = "#cf574d";

export function download(svg: SVGSVGElement, name: string, heading: string, details: string, caption: string) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", "1016");
  copy.setAttribute("height", "1080");
  copy.setAttribute("viewBox", "-254 -306 508 540");
  const header = (text: string, y: number, size: number) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "text");
    el.setAttribute("y", String(y));
    el.setAttribute("font-size", String(size));
    el.setAttribute("font-weight", size > 12 ? "600" : "400");
    el.textContent = text.length > 80 ? text.slice(0, 79) + "…" : text;
    copy.appendChild(el);
  };
  header(heading.length > 58 ? heading.slice(0, 57) + "…" : heading, -284, 13);
  header(details, -264, 10);
  header(caption, -249, 10);
  const file = new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 105) + ".svg";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function Ticks({ sector }: { sector: Sector }) {
  const s = sector.segment!;
  const span = s.end - s.start;
  const count = Math.min(8, span);
  return <>{Array.from({ length: count }, (_, i) => {
    const fraction = i / count;
    const angle = sector.start + (sector.end - sector.start) * fraction;
    const [x, y] = point(angle, 195);
    const [a, b] = point(angle, 201);
    const [tx, ty] = point(angle, 210);
    const base = (s.reverse ? s.end - Math.floor(fraction * span) : s.start + 1 + Math.floor(fraction * span));
    const label = span > 1000000 ? Number((base / 1e6).toFixed(2)) + "M"
      : span > 1000 ? Number((base / 1000).toFixed(2)) + "K" : String(base);
    const offset = Math.abs(tx) > 120 ? Math.min(1, 40 / (label.length * 6.5)) : 1;
    return <g key={i}>
      <line x1={x} x2={a} y1={y} y2={b} stroke="#7992a8" />
      <text x={tx} y={ty + 4} textAnchor={tx > 120 ? "start" : tx < -120 ? "end" : "middle"}
        fontSize="11" textLength={offset < 1 ? 41 : undefined} lengthAdjust="spacingAndGlyphs">{label}<title>{base.toLocaleString("en-US")}</title></text>
    </g>;
  })}</>;
}

function Ring({ sectors, colors }: { sectors: Sector[]; colors: Map<string, string> }) {
  const occupied: { x: number; y: number; w: number }[] = [];
  return <>{sectors.map((s, i) => {
    const title = s.segment ? rangeText(s.segment) : s.chr;
    const label = s.chr.length > 11 ? s.chr.slice(0, 10) + "…" : s.chr;
    const w = label.length * 3.8;
    // Stagger nearby labels (especially chr21, chr22, X and Y).
    const position = [211, 226].map(radius => point((s.start + s.end) / 2, radius))
      .find(([x, y]) => !occupied.some(p => Math.abs(p.y - y) < 13 && Math.abs(p.x - x) < p.w + w + 2));
    if (position) occupied.push({ x: position[0], y: position[1], w });
    return <g key={i}>
      <path d={sectorPath(s)} fill={colors.get(s.chr)}><title>{title}</title></path>
      {s.segment && sectors.length === 1 ? <Ticks sector={s} /> : position &&
        <text x={position[0]} y={position[1] + 4} fontSize="12" fontWeight="600">{label}<title>{title}</title></text>}
    </g>;
  })}</>;
}

export const InteractionPlot = memo(function InteractionPlot({
  diagram, colors, color, count, svg, focus, title, metric, ribbons,
}: {
  diagram: Diagram; colors: Map<string, string>; color: string; count: number;
  svg: RefObject<SVGSVGElement | null>; focus?: Pair; ribbons: boolean; title: string; metric: "score" | "count";
}) {
  const { sectors, bands } = diagram;
  const largest = Math.abs(bands[bands.length - 1]?.value) || 1;
  const single = sectors.length === 1 && !sectors[0].segment;
  return (
    <svg className="eg-interaction-plot" viewBox="-254 -234 508 468" ref={svg} role="img"
      aria-label={title} data-contacts={count} fontFamily="system-ui,sans-serif" textAnchor="middle" fill="#284057">
      <title>{title}</title>
      <rect x="-254" y="-306" width="508" height="540" fill="#fff" />
      <g>
        {bands.map((band, i) => {
          const { a, b, value, contact } = band;
          const highlight = !focus || (a === focus.a && b === focus.b) || (a === focus.b && b === focus.a);
          const fill = contact?.color || (value < 0 ? negative : contact ? color : colors.get(a));
          const curve = contact && !ribbons;
          const strength = Math.sqrt(Math.abs(value) / largest);
          const density = Math.min(1, Math.sqrt(140 / bands.length));
          const opacity = contact ? (0.11 + 0.76 * strength) * density : single ? 0.23 : 0.74;
          const text = contact
            ? (contact.name ? contact.name + " · " : "") + rangeText(contact.locus1) + " ↔ " + rangeText(contact.locus2) + " · Score " + number(value)
            : a + " ↔ " + b + " · " + (metric === "count" ? "Contacts " : "Total score ") + number(value);
          return <path key={i} className="eg-interaction-band" d={curve ? curvePath(band) : ribbonPath(band)}
            fill={curve ? "none" : fill} stroke={contact ? fill : "#fff"} strokeWidth={curve ? 1.2 : contact ? 0.65 : 0.12}
            opacity={highlight ? opacity : 0.04}>
            <title>{text}</title>
          </path>;
        })}
      </g>
      <Ring sectors={sectors} colors={colors} />
      {single && bands.length > 0 && <g>
        <text y="-5" fontWeight="650" fontSize="29">{number(bands[0].value)}</text>
        <text y="19" fontSize="14">{metric === "count" ? "Contacts" : "Total score"} within {sectors[0].chr}</text>
      </g>}
    </svg>
  );
});
