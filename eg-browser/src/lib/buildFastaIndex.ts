import { validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { FASTA_BASES, MAX_HEADER, MAX_INDEX_BYTES } from "./fastaBytes";

const CHUNK = 4 * 1024 * 1024;
const base = new Uint8Array(256);
for (const c of FASTA_BASES + FASTA_BASES.toLowerCase()) base[c.charCodeAt(0)] = 1;
const LF = 10, CR = 13, HEADER = 62;

// Keep byte offsets in the original file. A sequence line can itself be
// gigabytes long, so never accumulate a line of DNA or decode a whole chunk.
export async function buildFastaIndex(file: File, progress?: (bytes: number) => void): Promise<string> {
  const rows: string[] = [];
  const names = new Set<string>();
  const header = new Uint8Array(MAX_HEADER);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const encoder = new TextEncoder();
  let line = 1, lineStart = 0, lastBaseEnd = 0, indexBytes = 0;
  let inHeader = false, pendingCR = false, shortLine = false, blank = false;
  let name = "", length = 0, offset = 0, bases = 0, width = 0;

  function invalid(reason: string): never {
    throw new Error("FASTA line " + line + ": " + reason);
  }

  function finishSequence() {
    if (!name) return;
    if (!length) invalid("The preceding header has no sequence.");
    const row = [name, length, offset, bases, width].join("\t") + "\n";
    indexBytes += encoder.encode(row).length;
    if (indexBytes > MAX_INDEX_BYTES) throw new Error("The generated .fai exceeds the 32 MiB index limit.");
    rows.push(row);
  }

  function finishLine(end: number, eol: number) {
    const count = end - lineStart - eol;
    if (inHeader) {
      if (end - lastBaseEnd > MAX_HEADER) invalid("Shorten the header to less than 64 KiB.");
      let text: string;
      try {
        text = decoder.decode(header.subarray(0, count));
      } catch {
        invalid("Use a UTF-8 sequence header.");
      }
      name = /^>[ \t]*([^ \t]+)/.exec(text)?.[1] ?? "";
      if (name.startsWith(">") || !validChromosomeName(name)) invalid("Use a non-reserved sequence name without colons or control characters.");
      if (names.has(name)) invalid("Each sequence needs a unique name. Duplicate " + name + ".");
      names.add(name);
      offset = end;
      length = bases = width = 0;
      inHeader = shortLine = blank = false;
    } else if (!count) {
      // Blank lines may precede the next header, never interrupt a sequence.
      blank = true;
    } else {
      if (!name) invalid("Start each sequence with a > header.");
      if (blank) invalid("Remove blank lines within a sequence.");
      if (!length) {
        bases = count;
        // HTSlib counts a nominal LF for a single unterminated line.
        width = bases + (eol || 1);
      } else {
        if (shortLine || count > bases) invalid("Use equal line lengths except for a shorter final line.");
        if (eol && eol !== width - bases) invalid("Use consistent line endings within each sequence.");
      }
      shortLine = count < bases;
      length += count;
      lastBaseEnd = end - eol;
    }
    lineStart = end;
    line++;
  }

  if (!Number.isSafeInteger(file.size)) throw new Error("The FASTA exceeds the supported file size.");
  for (let start = 0; start < file.size; start += CHUNK) {
    const end = Math.min(start + CHUNK, file.size);
    const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
    if (bytes.length !== end - start) throw new Error("The FASTA changed while indexing. Select the file again.");
    if (!start && bytes[0] === 31 && bytes[1] === 139) {
      throw new Error("For BGZF, select the FASTA, .fai and .gzi together. Uncompress ordinary gzip before indexing.");
    }
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes[i];
      if (pendingCR && byte !== LF) invalid("Use LF or CRLF line endings.");
      if (byte === LF) {
        finishLine(start + i + 1, pendingCR ? 2 : 1);
        pendingCR = false;
      } else if (byte === CR) {
        pendingCR = true;
      } else if (inHeader) {
        const at = start + i - lineStart;
        if (at >= header.length) invalid("Shorten the header to less than 64 KiB.");
        header[at] = byte;
      } else if (byte === HEADER && start + i === lineStart) {
        finishSequence();
        header[0] = HEADER;
        inHeader = true;
      } else if (!base[byte]) {
        invalid("Use nucleotide symbols without spaces or numbers. Start each header on a new line.");
      }
    }
    progress?.(end);
  }
  if (pendingCR) invalid("Use LF or CRLF line endings.");
  if (lineStart < file.size) finishLine(file.size, 0);
  if (blank && name) invalid("Remove blank lines at the end of the FASTA.");
  finishSequence();
  if (!rows.length) throw new Error("The FASTA has no sequences.");
  return rows.join("");
}
