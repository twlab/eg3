import type { Span } from "./projection";
import type { NativeProfile } from "./nativeProfile";
import { baseSite, type SequenceRow } from "./sequence";

export interface CpG {
  // Native C, reference left base and navigation site are zero-based.
  c?: number;
  ref?: number;
  site?: number;
  kind: "shared" | "gain" | "loss" | "native";
}

export interface Ribbon extends Span {
  left: number;
  right: number;
}

export function referenceDNA(row: SequenceRow, view: Span) {
  return row.runs.map(run => run.sequence.slice(Math.max(0, view.start - run.start),
    Math.min(view.end, run.end) - run.start)).join("");
}

// Walk in reference order, preserving each native base (including those
// without a counterpart). Never assign individual positions inside a
// length-changing replacement. Require a single, continuous traversal.
export function projectProfile(ref: string, row: SequenceRow, view: Span) {
  const { range, blocks, partial } = row.lane;
  if (!range || partial || blocks.length !== 1 || blocks[0].start !== view.start || blocks[0].end !== view.end ||
      range.start < 0 || !Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) ||
      range.start >= range.end || range.end - range.start > 150000 || ref.length !== view.end - view.start) return;
  const reverse = blocks[0].reverse;
  const pieces = [...row.runs, ...row.extra.values()].sort((a, b) => a.start - b.start || a.end - b.end);
  const ribbons: Ribbon[] = [];
  const chunks: string[] = [];
  const mapping = new Int32Array(range.end - range.start).fill(-1);
  const toNative = new Int32Array(ref.length).fill(-1);
  let offset = 0;
  for (const run of pieces) {
    if (run.kind === "deletion") continue;
    if (run.first === undefined || run.reverse !== reverse) return;
    const mapped = run.kind !== "replacement" && run.kind !== "insertion";
    if (mapped && run.sequence.length !== run.end - run.start) return;
    const skip = mapped ? Math.max(0, view.start - run.start) : 0;
    const length = mapped ? Math.min(view.end, run.end) - run.start - skip : run.sequence.length;
    const first = reverse ? range.end - 1 - run.first : run.first - range.start;
    if (length <= 0) continue;
    if (offset !== first + skip || offset + length > mapping.length) return;
    chunks.push(run.sequence.slice(skip, skip + length));
    if (mapped) {
      const left = run.start + skip - view.start;
      const last = ribbons[ribbons.length - 1];
      if (last && last.end === left && last.right === offset) {
        last.end += length;
        last.right += length;
      } else {
        ribbons.push({ start: left, end: left + length, left: offset, right: offset + length });
      }
      for (let i = 0; i < length; i++) {
        mapping[offset + i] = left + i;
        toNative[left + i] = offset + i;
      }
    }
    offset += length;
  }
  if (offset !== mapping.length) return;
  const dna = chunks.join("");
  const sites: CpG[] = [];
  const anchored = (r: number, j: number, kind: CpG["kind"]) => {
    const refPos = view.start + r;
    const changed = dna[j] === ref[r] ? 1 : 0;
    const c = reverse ? range.end - 2 - j : range.start + j;
    sites.push({ ref: refPos, kind, c: kind === "loss" ? undefined : c,
      site: baseSite(refPos + (kind === "shared" ? 0 : changed)) });
  };
  for (let j = 0; j < dna.length - 1; j++) {
    if (dna[j] !== "C" || dna[j + 1] !== "G") continue;
    const r = mapping[j];
    if (r < 0 || mapping[j + 1] !== r + 1 || !/^[ACGT]{2}$/.test(ref.slice(r, r + 2))) {
      sites.push({ c: reverse ? range.end - 2 - j : range.start + j, kind: "native" });
    } else anchored(r, j, ref.slice(r, r + 2) === "CG" ? "shared" : "gain");
  }
  for (let r = 0; r < ref.length - 1; r++) {
    if (ref[r] !== "C" || ref[r + 1] !== "G") continue;
    const j = toNative[r];
    if (j >= 0 && toNative[r + 1] === j + 1 && /^[ACGT]{2}$/.test(dna.slice(j, j + 2)) &&
        dna.slice(j, j + 2) !== "CG") anchored(r, j, "loss");
  }
  return { sites, ribbons, reverse, range };
}

export type ProfileMap = NonNullable<ReturnType<typeof projectProfile>>;

export function scoresFor(profile?: NativeProfile) {
  return new Map(profile?.ont.records.map(record => [record.c, record.value]));
}

export function profileTSV(series: { label: string; contig: string; map: ProfileMap; profile: NativeProfile }[],
    reference: string, hash: string) {
  const lines = [["graph_hash", "reference", "ref_pair_start_1based", "path", "native_contig",
    "native_c_1based", "strand", "context", "ont_5mc_percent", "ont_status", "source"]];
  for (const { label, contig, map, profile } of series) {
    const values = scoresFor(profile);
    for (const { ref, c, kind } of map.sites) {
      const value = c === undefined ? undefined : values.get(c);
      const status = c === undefined ? "no CpG" : value !== undefined ? "measured"
        : profile.ont.status === "ok" ? "no data" : profile.ont.status;
      lines.push([hash, reference, ref === undefined ? "" : String(ref + 1), label, contig,
        c === undefined ? "" : String(c + 1), map.reverse ? "-" : "+", kind, String(value ?? ""), status,
        c === undefined ? "" : profile.ont.url]);
    }
  }
  return lines.map(fields => fields.join("\t")).join("\n") + "\n";
}
