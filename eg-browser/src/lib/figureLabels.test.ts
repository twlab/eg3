import { expect, it } from "vitest";
import { layoutLabels } from "./figureLabels";

const legend = { label: "Ruler", width: 50, height: 60, fontSize: 12, color: "#222", subLabels: [] };
const measure = (text: string, size: number) => Array.from(text).length * size / 2;

it("puts chromosome text at the bottom without growing an already tall row", () => {
  expect(layoutLabels({ ...legend, chromosome: "chr17" }, measure)).toEqual({
    height: 60,
    lines: [
      { text: "Ruler", color: "#222", size: 12, y: 12 },
      { text: "chr17", color: "#222", size: 11, y: 57 },
    ],
  });
});

it("wraps at word boundaries, preserves subtrack colors and expands a short row", () => {
  const { height, lines } = layoutLabels({
    ...legend, height: 20, label: "Dynamic plot",
    subLabels: [{ text: "CH12 H3K27ac", color: "#b22" }, { text: "H3K4me3" }],
  }, measure);
  expect(lines.map(line => line.text)).toEqual(["Dynamic", "plot", "CH12", "H3K27ac", "H3K4me3"]);
  expect(lines.map(line => line.color)).toEqual(["#222", "#222", "#b22", "#b22", "#222"]);
  expect(lines.map(line => line.y)).toEqual([12, 27, 41, 55, 69]);
  expect(height).toBe(72);
});

it("keeps long identifiers intact even across Unicode line breaks", () => {
  const label = "ENC🙂FF123XYZ";
  const { lines } = layoutLabels({ ...legend, width: 18, label }, measure);
  expect(lines.map(line => line.text)).toEqual(["ENC", "🙂FF", "123", "XYZ"]);
  expect(lines.map(line => line.text).join("")).toBe(label);
});

it("skips empty labels and does not add blank lines for a very narrow legend", () => {
  const empty = { ...legend, label: "  ", subLabels: [{ text: "" }] };
  expect(layoutLabels(empty, measure)).toEqual({ height: legend.height, lines: [] });
  const { lines } = layoutLabels({ ...empty, label: "XY", width: 3 }, measure);
  expect(lines.map(line => line.text)).toEqual(["X", "Y"]);
});
