import type { IGenome } from "wuepgg3-track/src/types";

export const FASTA_BASES = "ACGTURYSWKMBDHVNX.-";
export const MAX_HEADER = 64 * 1024;
export const MAX_INDEX_BYTES = 32 * 1024 * 1024;
export type Chromosomes = IGenome["chromosomes"];
export type Locus = { chr: string; start: number; end: number };
export type RemoteReference = { url: string; fai?: string; gzi?: string };
export type ReferenceInput = RemoteReference | { fasta: File; index?: File | string; gzi?: File };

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
