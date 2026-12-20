import { color as parseColor } from "d3";
import type BedRecord from "./BedRecord";
import ChromosomeInterval from "./ChromosomeInterval";
import Feature from "./Feature";

export type SegmentType = "pairwise" | "snv" | "snv2";
type SegmentColors = Record<string, string | Record<string, string>>;

export const PAIRWISE_COLORS = {
  deletion: "#bc8f8f",
  insertion: "blue",
  mismatch: {
    A: "#89c738",
    T: "#9238c7",
    C: "#e05144",
    G: "#3899c7",
    N: "#858585",
  },
};

export const SNV2_COLORS = {
  un_sequenced: "Linen",
  noncoding_insertion: "LightGrey",
  noncoding_deletion: "LightGrey",
  noncoding_mismatch: "LightGrey",
  silent: "DimGrey",
  frameshift: "FireBrick",
  missense: "CornflowerBlue",
  AA_deletion: "CornflowerBlue",
  AA_insertion: "CornflowerBlue",
  N_mask: "Linen",
  deletion_mask: "Linen",
};

function lookup(colors: SegmentColors, category: string, value: string) {
  if (!Object.prototype.hasOwnProperty.call(colors, category)) return;
  const entry = colors[category];
  if (typeof entry === "string") return entry;
  if (entry && Object.prototype.hasOwnProperty.call(entry, value)) return entry[value];
}

/** A 2022 segment track uses BED coordinates but its own fields from column 4 on. */
export class SegmentFeature extends Feature {
  readonly placementKey: string;

  private constructor(
    locus: ChromosomeInterval,
    readonly category: string,
    readonly segmentValue: string,
    readonly details: string[],
  ) {
    // Feature.value is reserved for quantitative data and strand splitting.
    super("", locus);
    this.placementKey = [locus.start, locus.end, category, segmentValue, ...details].join("\t");
  }

  static fromBed(record: BedRecord, type: SegmentType): SegmentFeature | null {
    if (!record || typeof record[3] !== "string") return null;
    const { chr, start, end } = record;
    if (typeof chr !== "string" || !chr.trim() ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end <= start) return null;

    const field = record[3].trim();
    if (!field) return null;
    const locus = new ChromosomeInterval(chr, start, end);
    if (type === "snv2") {
      // Empty columns are placeholders. Keep all subsequent text for the tooltip.
      const details: string[] = [];
      for (let i = 4; Object.prototype.hasOwnProperty.call(record, i); i++) {
        if (typeof record[i] === "string" && record[i].trim()) details.push(record[i]);
      }
      return new SegmentFeature(locus, field, "", details);
    }

    const colon = field.indexOf(":");
    if (colon < 1) return null;
    const category = field.slice(0, colon).trim();
    const value = field.slice(colon + 1).trim();
    return value ? new SegmentFeature(locus, category, value, []) : null;
  }

  getColor(segmentColors?: SegmentColors): string {
    const defaults = this.segmentValue ? PAIRWISE_COLORS : SNV2_COLORS;
    if (segmentColors && segmentColors !== defaults) {
      const override = lookup(segmentColors, this.category, this.segmentValue);
      if (typeof override === "string" && parseColor(override)) return override;
    }
    return lookup(defaults, this.category, this.segmentValue) ?? "blue";
  }
}
