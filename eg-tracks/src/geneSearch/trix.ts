import type { Choice, Source } from "./sources";

interface Block {
  prefix: string;
  offset: number;
}

// UCSC ixIxx writes a padded word prefix followed by ten hex digits.
// The first prefix in a bucket identifies a complete line in the .ix file.
export function parseTrixDirectory(text: string): Block[] {
  const blocks: Block[] = [];
  for (const line of text.trimEnd().split(/\r?\n/)) {
    const prefix = line.slice(0, -10);
    const hex = line.slice(-10);
    const offset = parseInt(hex, 16);
    const prev = blocks[blocks.length - 1];
    if (!prefix || !/^[0-9a-f]{10}$/i.test(hex) ||
        (prev ? prefix.length !== prev.prefix.length || prefix <= prev.prefix || offset <= prev.offset : offset !== 0)) {
      throw new Error("Invalid UCSC .ixx index");
    }
    blocks.push({ prefix, offset });
  }
  return blocks;
}

async function read(url: string, signal: AbortSignal, cache: RequestCache, range?: string, expected?: number, probe = false) {
  const response = await fetch(url, {
    credentials: "omit", signal, cache, headers: range ? { Range: range } : undefined,
  });
  if (!response.ok || !response.body || (range && response.status !== 206)) {
    await response.body?.cancel();
    throw new Error("Unable to read Trix index. Check byte ranges and CORS.");
  }
  const reader = response.body.getReader();
  let remaining = range ? 8 * 1024 * 1024 : 1024 * 1024;
  let text = "";
  const decoder = new TextDecoder(probe ? "latin1" : "utf-8");
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        if (expected !== undefined && expected !== 0) throw new Error("Truncated Trix block");
        return text + decoder.decode();
      }
      if (expected !== undefined) expected -= value.byteLength;
      remaining -= value.byteLength;
      if (remaining < 0) throw new Error("Trix block exceeds the size limit.");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

interface Reader {
  blocks?: Block[];
  cache: RequestCache;
  pages: Map<string, string>;
  size: number;
}

const readers = new Map<string, Reader>();

function reader(source: Pick<Source, "indexUrl" | "namesUrl">, reload = false) {
  const key = JSON.stringify([source.indexUrl, source.namesUrl]);
  const current: Reader = (!reload && readers.get(key)) || {
    cache: reload ? "reload" : "default", pages: new Map(), size: 0,
  };
  readers.delete(key);
  readers.set(key, current);
  if (readers.size > 3) readers.delete(readers.keys().next().value!);
  return current;
}

export function invalidateTrix(source: Pick<Source, "indexUrl" | "namesUrl">) {
  reader(source, true);
}

export async function preloadTrix(source: Source, signal: AbortSignal) {
  signal.throwIfAborted();
  const current = reader(source);
  current.blocks ??= parseTrixDirectory(await read(source.indexUrl, signal, current.cache));
  return current;
}

// A Trix word is followed by a space-separated list of itemID,wordPosition
// postings. Only resolve the selected term through BigBed's name index.
export async function searchTrix(source: Source, input: string, signal: AbortSignal, exactOnly = false): Promise<Choice[]> {
  const query = input.trim().toLowerCase();
  if (!query || query.length > 256 || /\s/.test(query)) return [];
  const key = query.replace(/\.\d+$/, "");
  if (!key) return [];
  const current = await preloadTrix(source, signal);
  const blocks = current.blocks!;
  const width = blocks[0].prefix.length;
  const hits = new Map<string, Choice>();
  let extraReads = 0;
  // Many Ensembl IDs share all five directory characters. A single
  // bucket can exceed 10 MB. Narrow it with small probes into the sorted
  // .ix file, always splitting on a complete line (byte offsets, not JS chars).
  const windowSize = 256 * 1024;
  async function range(start: number, end: number | undefined, typo: boolean, probe = false) {
    const key = "bytes=" + start + "-" + (end ? end - 1 : "");
    const cached = current.pages.get(key);
    if (cached !== undefined) return cached;
    if (typo && ++extraReads > 3) return;
    if (end && end - start > 8 * 1024 * 1024) throw new Error("Oversized Trix range");
    const text = await read(source.namesUrl, signal, current.cache, key, end && end - start, probe);
    current.pages.set(key, text);
    current.size += text.length;
    while (current.pages.size > 32 || current.size > 4 * 1024 * 1024) {
      const oldest = current.pages.keys().next().value!;
      current.size -= current.pages.get(oldest)!.length;
      current.pages.delete(oldest);
    }
    return text;
  }
  async function page(i: number, word: string, typo: boolean) {
    let start = blocks[i].offset;
    const end = blocks[i + 1]?.offset;
    let stop = blocks[i].prefix.startsWith(word) ? start : end;
    while (stop && stop - start > windowSize) {
      const mid = Math.floor((start + stop) / 2);
      const probe = await range(mid, mid + 8192, typo, true);
      if (probe === undefined) return;
      const nl = probe.indexOf("\n");
      const space = probe.indexOf(" ", nl + 1);
      if (nl < 0 || space < 0) break; // Unusually long posting list
      // The probe uses a single-byte decoder so nl is a byte index.
      const split = mid + nl + 1;
      const pivot = probe.slice(nl + 1, space);
      if (pivot <= word) start = split;
      else stop = split;
    }
    // Include terms straddling a split, but never parse a partial final line.
    const cut = end && stop !== undefined && end - start > 2 * windowSize && stop - start <= windowSize;
    const text = await range(start, cut ? start + 2 * windowSize : end, typo);
    if (text === undefined) return;
    const lines = cut ? text.slice(0, text.lastIndexOf("\n") + 1) : text;
    if (!/^[^\s<]+ [^\s]+,\d+(?:\s|$)/.test(lines)) {
      current.pages.clear();
      current.size = 0;
      throw new Error("Invalid UCSC .ix file");
    }
    return lines;
  }
  async function scan(word: string, typo = false) {
    const prefix = word.slice(0, width).padEnd(width);
    let i = 0;
    while (i + 1 < blocks.length && blocks[i + 1].prefix <= prefix) i++;
    for (let count = 0; i < blocks.length && count < 3; i++, count++) {
      signal.throwIfAborted();
      if (count && (exactOnly || typo || !blocks[i].prefix.startsWith(word))) break;
      const text = await page(i, word, typo);
      if (!text) return;
      for (let from = 0; from < text.length;) {
        const nl = text.indexOf("\n", from);
        const line = text.slice(from, nl < 0 ? undefined : nl);
        from = nl < 0 ? text.length : nl + 1;
        const space = line.indexOf(" ");
        if (space < 1) throw new Error("Invalid Trix entry");
        const term = line.slice(0, space);
        if (exactOnly && term !== query && term !== key) continue;
        if (!term.startsWith(word) || (typo && term !== word)) continue;
        const ids = new Set<string>();
        for (const token of line.slice(term.length + 1).trim().split(/\s+/)) {
          const item = /^(.+),\d+$/.exec(token)?.[1];
          if (!item || item.length > 1024) throw new Error("Invalid Trix entry");
          if (key === query || term === query || item.toLowerCase() === query) ids.add(item);
          if (ids.size > 4096) break;
        }
        if (!ids.size || ids.size > 4096) continue;
        const first = ids.values().next().value!;
        const symbol = first.toLowerCase().replace(/\.\d+$/, "") === term ? first : term.toUpperCase();
        hits.set(term, { symbol, rank: typo ? 4 : term === key || term === query ? 0 : 2, trix: { source, ids: [...ids] } });
        if (hits.size >= 50) return;
      }
    }
  }
  await scan(key);
  // Suggest a transposition, but avoid issuing a request for every possible spelling.
  if (!exactOnly && !hits.size && query === key && key.length >= 4 && key.length <= 32) {
    for (let i = key.length - 1; i >= 1 && hits.size < 50; i--) {
      if (key[i] !== key[i - 1]) await scan(key.slice(0, i - 1) + key[i] + key[i - 1] + key.slice(i + 1), true);
    }
  }
  return [...hits.values()];
}
