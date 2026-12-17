import { describe, expect, it } from "vitest";
import { makeVcfColorScale } from "./VcfColorScale";

describe("VCF color scale", () => {
  const raw = { QUAL: 0, INFO: { AF: [0.75] } };
  const wrapped = { variant: { QUAL: 50, INFO: { AF: [0] } } };
  const placements = [{ feature: raw }, { feature: wrapped }];

  it("uses allele frequency when requested, including for raw records", () => {
    const color = makeVcfColorScale(placements, { colorScaleKey: "AF" });
    expect(color(raw)).toBe("rgb(0, 0, 255)");
    expect(color(wrapped)).toBe("rgb(255, 0, 0)");
  });

  it("uses quality for both the scale and the rendered color in QUAL mode", () => {
    const color = makeVcfColorScale(placements, { colorScaleKey: "QUAL" });
    expect(color(raw)).toBe("rgb(255, 0, 0)");
    expect(color(wrapped)).toBe("rgb(0, 0, 255)");
  });

  it("uses the low color for missing data without dividing by zero", () => {
    const color = makeVcfColorScale(undefined, {
      colorScaleKey: "AF",
      lowValueColor: "green",
    });
    expect(color({ QUAL: 50 })).toBe("rgb(0, 128, 0)");
  });
});
