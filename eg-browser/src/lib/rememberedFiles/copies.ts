import type { LocalFastaFiles, ReferenceInput } from "../fastaBytes";
import type { BrowserSession } from "../redux/slices/browserSlice";
import { MAX_COPY_BYTES, type StoredGroup } from "./storage";
import { trackGroups, type FileGroup } from "./tracks";

export const DNA = "reference";
export type Attached = FileGroup & { label: string };

export function dnaGroup(local: LocalFastaFiles): Attached {
  return { key: DNA, label: "Reference DNA",
    files: [local.fasta, local.index, ...(local.gzi ? [local.gzi] : [])] };
}

export function asCopies({ key, label, files }: Attached): StoredGroup {
  return { key, label, files: files.map(file => ({ kind: "copy", file })) };
}

// Only the derived gene track and its two indexes need to survive a refresh.
// Prefer those if the reference won't fit. Show the exact choice before saving.
export function assemblyCopyChoice(reference?: ReferenceInput, annotation?: File[]) {
  const local = reference && "fasta" in reference ? reference : undefined;
  const index = local?.index;
  const dnaBytes = local ? local.fasta.size + (local.gzi?.size ?? 0) +
    (typeof index === "string" ? new Blob([index]).size : index?.size ?? 0) : 0;
  const geneBytes = annotation?.reduce((n, file) => n + file.size, 0) ?? 0;
  const genes = geneBytes > 0 && geneBytes <= MAX_COPY_BYTES;
  const dna = dnaBytes > 0 && dnaBytes + (genes ? geneBytes : 0) <= MAX_COPY_BYTES;
  return {
    genes, dna,
    bytes: (genes ? geneBytes : 0) + (dna ? dnaBytes : 0),
    excludedDna: !!dnaBytes && !dna, excludedGenes: !!geneBytes && !genes,
  };
}

export function assemblyCopies(
  choice: ReturnType<typeof assemblyCopyChoice>, session: BrowserSession, reference?: LocalFastaFiles,
) {
  const groups = choice.genes ? trackGroups(session) : [];
  if (choice.genes && (groups.length !== 1 || groups[0].files.length !== 3)) {
    throw new Error("Could not prepare the gene track and its two indexes for this session.");
  }
  if (choice.dna) {
    if (!reference) throw new Error("Choose the matching FASTA and index again.");
    groups.unshift(dnaGroup(reference));
  }
  return groups.map(asCopies);
}
