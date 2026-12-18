export interface NameHit {
  symbol: string;
  chrom: string;
  start: number;
  end: number;
  strand: string;
  geneId: string;
  matched: string;
  rank: number;
}

const PREFIX_LIMIT = 50;
const MATCH_LIMIT = 4096;
const PREFIX_CANDIDATES = 2048;
const MAX_TERMS = 1_500_000;

function readTerm(text: string, start: number) {
  const symbol = start === 0 || text[start - 1] === "\n";
  let end = start;
  while (end < text.length && text[end] !== "\t" && text[end] !== "\n" && (symbol || text[end] !== ",")) end++;
  return text.slice(start, end);
}

// Keep only the original TSV and one 32-bit character offset per term. A
// human annotation can have hundreds of thousands of searchable accessions.
export class NameIndex {
  private readonly offsets: Uint32Array;
  private readonly text: string;
  readonly bytes: number;

  constructor(source: string) {
    const text = source.replace(/\r\n/g, "\n");
    this.text = text;
    const positions: number[] = [];
    if (!text) throw new Error("Empty refBed search index.");
    for (let i = 0; i < text.length;) {
      const nl = text.indexOf("\n", i);
      const end = nl < 0 ? text.length : nl;
      const fields = text.slice(i, end).split("\t", 8);
      const [symbol, chrom, a, b, strand, gene, ids] = fields;
      if (fields.length !== 7 || !symbol || !chrom || !/^[+.-]$/.test(strand) ||
          !/^\d+$/.test(a) || !/^\d+$/.test(b) || +a >= +b || !Number.isSafeInteger(+b) ||
          gene.includes(",") || /^,|,,|,$/.test(ids)) {
        throw new Error("Invalid refBed search index. Check the names file.");
      }
      if (ids.length > 256 * 1024 || Math.max(symbol.length, chrom.length, gene.length) > 1024) {
        throw new Error("Oversized refBed index entry.");
      }
      positions.push(i);
      const txStart = end - ids.length;
      if (gene) positions.push(txStart - 1 - gene.length);
      if (ids) {
        positions.push(txStart);
        for (let j = txStart; j < end; j++) if (text[j] === ",") positions.push(j + 1);
      }
      if (positions.length > MAX_TERMS) throw new Error("Too many terms in refBed search index.");
      i = end + 1;
    }

    const terms = positions.map(at => readTerm(text, at).toLowerCase());
    const order = Uint32Array.from(positions.keys());
    order.sort((a, b) => terms[a] < terms[b] ? -1 : Number(terms[a] > terms[b]));
    this.offsets = order.map(i => positions[i]);
    this.bytes = this.offsets.byteLength + text.length * (/[^\u0000-\u00ff]/.test(text) ? 2 : 1);
  }

  private lowerBound(query: string) {
    let lo = 0, hi = this.offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (readTerm(this.text, this.offsets[mid]).toLowerCase() < query) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  search(input: string): NameHit[] {
    const query = input.trim().toLowerCase();
    if (!query) return [];
    const hits = new Map<number, NameHit>();
    const text = this.text;
    const scan = (prefix: string, typo = false) => {
      let partial = 0;
      for (let i = this.lowerBound(prefix); i < this.offsets.length; i++) {
        const at = this.offsets[i];
        const matched = readTerm(text, at);
        const term = matched.toLowerCase();
        if (!term.startsWith(prefix) || (typo && term !== prefix)) break;
        const row = text.lastIndexOf("\n", at) + 1;
        const isSymbol = row === at;
        if (typo && !isSymbol) continue;
        const rank = typo ? 4
          : term === query ? 0
          : isSymbol ? 2
          : /^\.\d+$/.test(term.slice(query.length)) ? 1
          : 3;
        // Broad prefixes such as ENST may cover every transcript. Exact
        // spelling comes first in sorted order and never uses this budget.
        if (rank > 1 && ++partial > PREFIX_CANDIDATES) break;
        if ((hits.get(row)?.rank ?? Infinity) <= rank) continue;
        const nl = text.indexOf("\n", row);
        const [symbol, chrom, a, b, strand, geneId] = text.slice(row, nl < 0 ? undefined : nl).split("\t", 6);
        hits.set(row, { symbol, chrom, start: +a, end: +b, strand, geneId, matched, rank });
        if (hits.size > MATCH_LIMIT) throw new Error("Too many exact gene matches.");
      }
    };
    scan(query);
    if (!hits.size && query.length >= 4 && query.length <= 64) {
      // An adjacent transposition is a suggestion only, never an automatic jump.
      for (let i = 1; i < query.length; i++) {
        if (query[i] === query[i - 1]) continue;
        scan(query.slice(0, i - 1) + query[i] + query[i - 1] + query.slice(i + 1), true);
      }
    }

    // Keep every exact locus. For autocomplete prefer distinct symbols so a
    // single multi-locus gene cannot crowd out the other suggestions.
    const seen = new Set<string>();
    const primary: NameHit[] = [], extra: NameHit[] = [];
    let count = 0;
    for (const hit of [...hits.values()].sort((a, b) => a.rank - b.rank)) {
      if (hit.rank <= 1 || !seen.has(hit.symbol)) {
        primary.push(hit);
        seen.add(hit.symbol);
        if (hit.rank > 1 && ++count >= PREFIX_LIMIT) break;
      } else extra.push(hit);
    }
    return primary.concat(extra.slice(0, PREFIX_LIMIT - count));
  }
}
