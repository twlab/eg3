import type { IGenome } from "wuepgg3-track/src/types";

export const FASTA_BASES = "ACGTURYSWKMBDHVNX.-";
export const MAX_HEADER = 64 * 1024;
export const MAX_INDEX_BYTES = 32 * 1024 * 1024;
export type Chromosomes = IGenome["chromosomes"];
export type Locus = { chr: string; start: number; end: number };
export type RemoteReference = { url: string; fai?: string; gzi?: string };
export type LocalFastaFiles = { fasta: File; index: File; gzi?: File };
export type ReferenceInput = RemoteReference | { fasta: File; index?: File | string; gzi?: File };

export function localFastaSize({ fasta, index, gzi }: LocalFastaFiles) {
  return fasta.size + index.size + (gzi?.size ?? 0);
}

export function fastaFiles(files: FileList | File[]) {
  const entries = Array.from(files);
  const indexes = entries.filter(file => /\.fai$/i.test(file.name));
  const blocks = entries.filter(file => /\.gzi$/i.test(file.name));
  const data = entries.filter(file => !/\.(fai|gzi)$/i.test(file.name));
  if (indexes.length > 1 || blocks.length > 1 || data.length !== 1) return;
  return { fasta: data[0], index: indexes[0] as File | undefined, gzi: blocks[0] as File | undefined };
}

export interface ByteSource {
  readonly size: number;
  read(start: number, end: number): Promise<Uint8Array>;
}

export function fileBytes(file: File): ByteSource {
  return {
    size: file.size,
    async read(start, end) {
      if (start < 0 || end < start || end > file.size || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
        throw new Error("This interval is outside the file. Check the index.");
      }
      return new Uint8Array(await file.slice(start, end).arrayBuffer());
    },
  };
}
