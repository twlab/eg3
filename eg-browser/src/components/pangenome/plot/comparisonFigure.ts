import type { Figure } from "@/lib/figureDownload";
import type { Mode } from "../comparison";
import type { Lane, Span } from "./projection";
import { plotVectors } from "./figureVectors";

interface View extends Span {
  rows: Lane[];
  reference: string;
  mode: Mode;
  sourceHash?: string;
}

const num = (n: number) => n.toLocaleString("en-US");
const pad = 24, left = 306, axis = 1000, right = left + axis, width = right + pad;
const font = "Arial, sans-serif";

function element<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function location(lane: Lane) {
  const { contig, range, blocks, partial } = lane;
  if (partial) return contig + " · Partial mapping";
  if (!range) return blocks.length ? "No aligned bases" : "No mapped segment";
  return contig + ":" + num(range.start + 1) + "–" + num(range.end);
}

// Only explicitly marked rows participate. This keeps the same packing, bins
// and order as the interactive plot, independent of scrolling and hover state.
export function comparisonFigure(trigger: HTMLButtonElement, view: View): Figure {
  const root = trigger.closest<HTMLElement>(".eg-pg-plot")!;
  const parts = Array.from(root.querySelectorAll<HTMLElement | SVGSVGElement>("[data-figure-row]"));
  if (!parts.length) throw new Error("Wait for the graph to appear and try again.");
  if (parts.some(p => p.dataset.state === "loading" || p.getAttribute("aria-busy") === "true")) {
    throw new Error("Tracks are still loading. Wait for them to finish and try again.");
  }
  if (parts.some(p => p.dataset.failed)) {
    throw new Error("A track failed to load or map. Retry it or hide it before exporting.");
  }
  const { rows, start, end, reference, mode, sourceHash } = view;
  const preset = root.closest<HTMLElement>(".eg-graph")?.dataset.preset;
  const release = preset === "hprc" ? "HPRC v2.1" : preset ? "HPRC release 1" : "";
  const native = mode === "epigenome";
  const pin = native && root.dataset.pinSummary;
  const style = getComputedStyle(root);
  const color = (name: string) => style.getPropertyValue("--" + name).trim();
  const ink = style.color, muted = color("panel-muted"), rule = color("panel-line");
  const laneColor = (lane: Lane) => color(["pg-reference", "pg-teal", "pg-blue"][lane.color % 3]);
  const sheet = element("svg", { width, "font-family": font, fill: ink, role: "img" });
  const title = element("title", {});
  const heading = reference + ":" + num(start + 1) + "–" + num(end);
  const name = mode[0].toUpperCase() + mode.slice(1);
  title.textContent = name + " · " + heading;
  const desc = element("desc", {});
  desc.textContent = "One-based inclusive reference interval." +
    (sourceHash ? " Source graph SHA-256 " + sourceHash + "." : "");
  sheet.append(title, desc);
  const measure = document.createElement("canvas").getContext("2d")!;
  let group = element("g", {});
  sheet.append(group);
  function text(x: number, y: number, value: string, size = 14, fill = muted, bold = false,
      anchor = "start", max = left - pad - 24) {
    const weight = bold ? 700 : 400;
    const label = element("text", { x, y, fill, "font-size": size, "font-weight": weight, "text-anchor": anchor });
    label.textContent = value.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");
    measure.font = weight + " " + size + "px " + font;
    if (measure.measureText(value).width > max) {
      label.setAttribute("textLength", String(max));
      label.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
    group.append(label);
  }
  function rect(x: number, y: number, w: number, h: number, fill: string) {
    group.append(element("rect", { x, y, width: w, height: h, fill }));
  }
  text(pad, 34, heading, 22, ink, true, "start", width - 400);
  text(right, 33, (release && release + " · ") + name, 18, ink, true, "end");
  text(pad, 68, "Reference (bp)", 15, muted, true);
  const divisions = Math.min(4, end - start - 1);
  for (let i = 0; i <= divisions; i++) {
    const fraction = i / (divisions || 1);
    const x = left + fraction * axis;
    text(x, 67, num(start + 1 + Math.round(fraction * (end - start - 1))), 15, muted, false,
      !i ? "start" : i === divisions ? "end" : "middle");
    rect(x, 73, 1, 6, muted);
  }
  let y = 79;
  function row(height: number, grid = !native) {
    group = element("g", { transform: "translate(0," + y + ")" });
    sheet.append(group);
    rect(pad, 0, right - pad, 1, rule);
    if (grid) {
      for (let i = 0; i <= divisions; i++) rect(left + axis * i / (divisions || 1), 0, 1, height, rule);
    }
    y += height;
  }
  function laneLabel(lane: Lane, center: number) {
    const directions = new Set(lane.blocks.map(block => block.reverse));
    const strand = !lane.color ? "Reference" : directions.size > 1 ? "Mixed"
      : !directions.size ? "" : directions.has(true) ? "−" : "+";
    rect(pad, center - 19, 5, 38, laneColor(lane));
    text(pad + 14, center - 3, lane.label, 17, ink, true, "start", strand.length > 1 ? 155 : 210);
    text(left - 15, center - 3, strand, 14, muted, false, "end");
    text(pad + 14, center + 16, location(lane));
  }
  function graph(svg: SVGSVGElement, height: number, top = 0) {
    group.append(plotVectors(svg, left, top, axis, height));
  }
  function percent(top: number, bottom: number) {
    text(left - 9, top + 5, "100%", 13, muted, false, "end");
    text(left - 9, bottom + 5, "0%", 13, muted, false, "end");
  }
  // When the two paths flank the Tube, put each donor heading beside
  // its first assay. The reference alone sits beside the shared curve.
  let pending: Lane | undefined;
  for (const part of parts) {
    const donor = pending;
    pending = undefined;
    const { figureRow, index, state } = part.dataset;
    const svg = part instanceof SVGSVGElement ? part : part.querySelector("svg");
    switch (figureRow) {
      case "lane":
        row(58);
        laneLabel(rows[Number(index)], 29);
        graph(svg!, 46, 6);
        break;
      case "tube": {
        const lanes = root.dataset.paired ? rows.slice(0, 1) : rows;
        const height = Math.max(76, lanes.length * 54);
        row(height);
        lanes.forEach((lane, i) => laneLabel(lane, (i + .5) * height / lanes.length));
        graph(svg!, height);
        break;
      }
      case "donor":
        pending = rows[Number(index)];
        break;
      case "methylation": {
        const shift = donor ? 36 : 0;
        row(80 + shift);
        if (donor) laneLabel(donor, 25);
        const info = part.querySelectorAll(".eg-oh-info span");
        const extra = Number(part.dataset.nativeOnly);
        text(pad + 14, shift + 23, "ONT 5mC", 15, ink, true);
        text(pad + 14, shift + 43, info[0].textContent + (extra ? " · " + num(extra) + " native only" : ""), 14, muted, false, "start", 210);
        text(pad + 14, shift + 66, info[1].textContent ?? "");
        const top = donor ? 42 : 8;
        percent(top + 7, top + 42);
        graph(svg!, 64, top);
        break;
      }
      case "profile": {
        const label = part.querySelector(".eg-profile-label")!;
        const donor = label.querySelector("strong")!;
        const [contig, range] = label.querySelectorAll("span");
        const extra = label.querySelector(".eg-profile-native");
        // Read only the resolved pin. Hover may be on a different site, and
        // the same CpG can be at different fractions of the two native axes.
        const { pinAt, pinC, pinValue } = part.dataset;
        const marked = pin && pinAt !== undefined && pinValue;
        row(marked ? 148 : 136);
        text(pad, 21, donor.textContent!, 17, getComputedStyle(donor).color, true);
        text(pad, 41, contig.textContent! + "  ·  " + range.textContent!, 14, muted, false, "start", 222);
        text(pad, 64, "ONT 5mC", 15, ink, true);
        text(pad, 83, label.querySelector("b")!.textContent!, 14, muted, false, "start", 212);
        if (extra) text(pad, 102, extra.textContent!, 14, color("pg-substitution"));
        text(pad, 122, label.querySelector("span:last-of-type")!.textContent!);
        percent(39, 90);
        graph(svg!, 106, 14);
        for (const insert of part.querySelectorAll<HTMLElement>(".eg-profile-insertion")) {
          text(left + parseFloat(insert.style.left) * 10, 28, insert.textContent!, 12, ink, false, "middle", 115);
        }
        if (marked) {
          const x = left + Number(pinAt);
          const loss = pinC === undefined;
          const note = loss ? pinValue : "Native C " + num(Number(pinC) + 1) + " · " + pinValue;
          const toRight = x < left + axis / 2;
          // Bracket the bar without painting over its height. Loss ticks
          // sit on the reference ribbon, above the methylation scale.
          const top = loss ? 18 : 38;
          group.append(element("path", { d: `M${x - 4} ${top}V122M${x + 4} ${top}V122`,
            stroke: ink, "stroke-dasharray": "3 3", fill: "none" }));
          group.append(element("path", { d: `M${x} 124l6 9h-12Z`, fill: ink }));
          text(x + (toRight ? 12 : -12), 135, note, 15, ink, true, toRight ? "start" : "end", axis / 2 - 16);
        }
        break;
      }
      case "track": {
        const label = part.previousElementSibling!;
        const track = label.querySelector(":scope > div[title]")!;
        const scale = label.querySelector(":scope > span")!;
        const hidden = label.querySelector(".eg-interval-hidden");
        const plotHeight = svg?.viewBox.baseVal.height ?? 0;
        const missing = part.dataset.missingStrand;
        const note = missing ? missing + " strand unavailable" : hidden?.textContent?.split(" · ")[0];
        const shift = donor ? 38 : 0;
        const height = Math.max((note ? 70 : 56) + shift, plotHeight + 10);
        row(height);
        if (donor) laneLabel(donor, 25);
        const center = (height + shift - (note ? 18 : 0)) / 2;
        text(pad + 14, center - 2, track.textContent!, 15, ink, true);
        const limits = part.dataset.layer === "rna" ?
          "Native strand  " + Array.from(scale.children, n => n.textContent).join(" / ") : scale.textContent!;
        text(pad + 14, center + 16, limits);
        if (note) text(pad + 14, center + 34, note);
        if (state === "ready" || missing) graph(svg!, plotHeight, (height - plotHeight) / 2);
        else text(left + 12, height / 2 + 5, state === "empty" ?
          part.querySelector(".eg-interval-status, .eg-sig-status")!.textContent! : "Track unavailable");
        break;
      }
      case "unavailable":
      case "unassigned":
        row(56);
        if (donor) laneLabel(donor, 28);
        else text(pad + 14, 33, part.dataset.path ?? "Donor tracks", 15, ink, true);
        text(left + 12, 33, figureRow === "unassigned" ? "No track assigned to this path" : "Donor interval unavailable");
        break;
    }
  }
  if (pin) {
    row(40, false);
    text(pad, 25, "Pinned CpG", 15, ink, true);
    text(left, 25, pin, 15, ink, true, "start", axis);
  }
  row(0, false);
  let x = pad;
  function key(label: string, fill?: string, shape?: "up" | "down" | "pin" | "tick") {
    if (fill) {
      if (shape === "up" || shape === "down") {
        const d = shape === "up" ? " 29l6 -10l6 10Z" : " 19l6 10l6 -10Z";
        group.append(element("path", { d: "M" + x + d, fill }));
      } else if (shape === "pin") {
        group.append(element("path", { d: "M" + (x + 5) + " 16v16", stroke: fill, "stroke-dasharray": "4 2", "stroke-width": 2 }));
      } else if (shape === "tick") rect(x + 4, 23, 4, 6, fill);
      else rect(x, 18, 11, 11, fill);
    }
    text(x + (fill ? 17 : 0), 29, label, 14, muted, false, "start", axis);
    x += measure.measureText(label).width + (fill ? 41 : 24);
  }
  if (native) {
    key("Ribbons connect the reference to each donor’s native axis.");
    key("Shared CpG", color("pg-blue"));
  } else if (mode === "tube") key("Curves show sequence differences from the reference.");
  else for (const kind of ["Substitution", "Insertion", "Deletion", "Replacement"]) {
    key(kind, color("pg-" + kind.toLowerCase()));
  }
  if (native || root.querySelector(".eg-oh-track")) {
    key("CpG gain", color("pg-insertion"), native ? undefined : "up");
    key("CpG loss", color("pg-deletion"), native ? undefined : "down");
    key(native ? "Native only" : "Inserted CpGs", color("pg-substitution"), native ? undefined : "pin");
    key("No score", muted, "tick");
  }
  const height = y + 47;
  sheet.setAttribute("height", String(height));
  sheet.setAttribute("viewBox", "0 0 " + width + " " + height);
  sheet.insertBefore(element("rect", { width, height, fill: style.backgroundColor }), sheet.querySelector("g"));
  return { svg: new XMLSerializer().serializeToString(sheet), width, height };
}
