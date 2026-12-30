import { hprcSource } from "../hprc";
import type { HaplotypeSummary } from "./bounds";
import menu from "./hprc-picker.json";

// An optimization for one known immutable object, never the authority for
// coordinates. Other pairs still discover all names from their own index.
export function hprcPicker(url: string, etag: string | null | undefined, sourceHash: string) {
  if (url !== hprcSource.indexUrl || etag !== '"c7d88717c83a48d41f55948fc5e79469"' ||
      sourceHash !== menu.sha256) return;
  const row = (isReference: boolean) => (fields: (string | number)[]): HaplotypeSummary => ({
    sample: String(fields[0]), haplotype: Number(fields[1]),
    contig: String(fields[2]), fragments: Number(fields[3]), isReference,
  });
  return [...menu.refs.map(row(true)), ...menu.donors.map(row(false))].sort((a, b) =>
    Number(b.isReference) - Number(a.isReference) || a.sample.localeCompare(b.sample) || a.haplotype - b.haplotype);
}
