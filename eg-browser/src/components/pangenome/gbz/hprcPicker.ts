import { hprcSource } from "../hprc";
import type { HaplotypeSummary } from "./bounds";
import menu from "./hprc-picker.json";
import type { RemoteIndex } from "./remote";
import type { readIndexManifest } from "./sidecar";

const indexETag = '"c7d88717c83a48d41f55948fc5e79469"';

// The physical layout belongs to these two immutable objects, not to the
// path index format. These are the 64 KiB blocks read on *every* open by
// openSidecar.verify and SqliteWasmGbzSource.open, independent of the locus.
// Re-record with scripts/benchmarks/hprc.mjs when rebuilding this pair.
export function hprcStartup(graphUrl: string, indexUrl: string, index: RemoteIndex,
  version: ReturnType<typeof readIndexManifest>) {
  if (graphUrl !== hprcSource.url || indexUrl !== hprcSource.indexUrl ||
      index.etag !== indexETag || index.size !== 1_918_005_248 || !index.preload ||
      version.sourceHash !== menu.sha256 || version.format !== 2 ||
      version.size !== 10_050_412_544 || version.etag !== '"eaf5aa05b1f22aafcff32b94a18b34a9-1199"') return;
  return {
    graph: [149830, 149864], // ReferenceIndex root and left child
    index: [
      9, 1, [73, 3], // checksum lookups for block zero and ReferenceIndex
      9316, 150, 122, // first eg3_anchors row
    ],
  } as const;
}

// An optimization for one known immutable object, never the authority for
// coordinates. Other pairs still discover all names from their own index.
export function hprcPicker(url: string, etag: string | null | undefined, sourceHash: string) {
  if (url !== hprcSource.indexUrl || etag !== indexETag ||
      sourceHash !== menu.sha256) return;
  const row = (isReference: boolean) => (fields: (string | number)[]): HaplotypeSummary => ({
    sample: String(fields[0]), haplotype: Number(fields[1]),
    contig: String(fields[2]), fragments: Number(fields[3]), isReference,
  });
  return [...menu.refs.map(row(true)), ...menu.donors.map(row(false))].sort((a, b) =>
    Number(b.isReference) - Number(a.isReference) || a.sample.localeCompare(b.sample) || a.haplotype - b.haplotype);
}
