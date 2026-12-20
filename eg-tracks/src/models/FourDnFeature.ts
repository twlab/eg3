import type BedRecord from "./BedRecord";
import ChromosomeInterval from "./ChromosomeInterval";
import Feature from "./Feature";

export interface FourDnImage {
  accession: string;
  imageId: string;
  dataset: string;
  biosource: string;
  assay: string;
  condition: string;
  replicate: string;
  lab: string;
  fileUrl?: string;
  viewerUrl?: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function imageIdentifier(image: Record<string, unknown>): string {
  let id = image.imageId;
  // Some mm10 records have an empty imageId but include it in the old PathViewer URL.
  // Only recover the numeric identifier. Never navigate to a URL from the BED file.
  if (id == null || id === "") {
    id = text(image.omerolink).match(
      /^https:\/\/omero\.hms\.harvard\.edu\/pathviewer\/vanilla-viewer\/(\d+)\/?$/,
    )?.[1];
  }
  if (typeof id !== "string" && typeof id !== "number") return "";
  return /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id)) ? String(id) : "";
}

function parseImage(record: unknown): FourDnImage | null {
  if (!isRecord(record)) return null;
  const details = isRecord(record.details) ? record.details : {};
  const candidate = text(details.accession);
  const accession = /^4DNFI[A-Z0-9]{7}$/.test(candidate) ? candidate : "";
  const imageId = imageIdentifier(record);
  if (!accession && !imageId) return null;

  const result: FourDnImage = {
    accession,
    imageId,
    dataset: text(details.dataset),
    biosource: text(details.biosource_name),
    assay: text(details.experiment_type),
    condition: text(details.condition).replace(/^none$/i, ""),
    replicate: text(details.replicate_info),
    lab: text(details.lab_name),
  };
  if (accession) result.fileUrl = `https://data.4dnucleome.org/files-microscopy/${accession}/`;
  if (imageId) result.viewerUrl = `https://omero.hms.harvard.edu/pathviewer/viewer/untiled/${imageId}/`;
  return result;
}

/** One indexed BED interval can contain hundreds of 4DN microscopy files. */
export class FourDnFeature extends Feature {
  readonly placementKey: string;

  private constructor(locus: ChromosomeInterval, readonly images: FourDnImage[]) {
    super("", locus, "", images.length);
    const keys = images.map(image => image.accession || image.imageId);
    this.placementKey = [locus.start, locus.end, ...keys].join(",");
  }

  static fromBed(record: BedRecord): FourDnFeature | null {
    if (!record || typeof record[3] !== "string") return null;
    const { chr, start, end } = record;
    if (typeof chr !== "string" || !chr.trim() ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end <= start) return null;

    let entries: unknown;
    try {
      entries = JSON.parse(record[3]);
    } catch {
      return null;
    }
    if (!Array.isArray(entries)) return null;

    const images = new Map<string, FourDnImage>();
    for (const entry of entries) {
      const image = parseImage(entry);
      if (!image) continue;
      const key = image.accession || image.imageId;
      if (!images.has(key)) images.set(key, image);
    }
    if (!images.size) return null;
    return new FourDnFeature(new ChromosomeInterval(chr, start, end), [...images.values()]);
  }
}
