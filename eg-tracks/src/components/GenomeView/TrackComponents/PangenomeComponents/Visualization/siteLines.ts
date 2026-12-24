import type { CopySpan } from "./copyStretch";
import type { SiteMarkKind, SiteSpan } from "./nestedMarks";

/* ══════════════════════════════════════════════════════════════════════════
   The lines that say where a multiallelic or nested site is
   (PLAN-site-bullets.md in eg3/claude-memory; the user, 2026-12-06: "i
   want to have lines that tells us the section of nested and multi ...
   somewhat thin not too distracting").

   A site (nestedMarks.ts SiteSpan) is a stretch of the reference between
   two anchor nodes, the same for every haplotype. Its section is that
   stretch alone, without the anchors (the user, 2026-12-07: "can you make
   nest, multi drawing boundry not include the anchor?"; for a day before
   it took in a few bases of each anchor): a thin line runs down through
   every row where the left anchor ends and one where the right anchor
   starts. With the gaps shown, the room of an insertion at either end of
   the site is inside the lines.

   A site with no base of the reference between its anchors - its alleles
   differ by inserted bases alone - has no room for two lines: it is one
   line straight down the rows, at its place (the user: "There are cases
   where its an insertion and theres no room to draw a boundry, you can
   make those just a ticker half way the top |", then "for the ticker it
   justs one line straight down"). So is any site under SITE_EDGE_MIN_PX
   wide: one line at its middle.

   Lines of different sites that land on the same or the neighbouring
   pixel are drawn once (the user, 2026-12-06: "if overlap draw only 1 at
   that position because right now some spots it looks thick"): the later
   takes the earlier's place.

   Above the reference bar a site's two lines slant up to one point under
   its number of alleles ("I want the top to do a /\ to the number";
   RefBar.tsx), where there is room for the number. Below a pixel a base
   a site and a copies stretch are drawn the same way, by their lines
   and their roof, with no band on the rows (SITE_LINES_ZOOMED_OUT; a
   band of the site's colour was tried on 2026-12-07 and taken out the
   same night).
   ══════════════════════════════════════════════════════════════════════════ */

/** What a section is: a multiallelic or nested site, or a copies stretch
    (copyStretch.ts; the user, 2026-12-07: "draw the section like
    multi/nested ... we basically kind of treat it like a multi or nested
    site"). */
export type SectionKind = SiteMarkKind | "copies";

/** A stretch of the reference the lines bracket: a site, between its
    anchors (`before` and `after`, the anchors' bases, are no longer inside
    the lines), or a copies stretch, which ends where the repeat ends. */
export interface SectionSpan {
  key: string;
  refAt: number;
  refLen: number;
  before?: number;
  after?: number;
  kind: SectionKind;
  alleles: number;
  /** A copies stretch the band's edge cuts: no line on that side. */
  cut?: CopySpan["cut"];
}

/** The band's sections: its sites, and the copies stretches shown. */
export function sectionsOf(sites: SiteSpan[], copies: CopySpan[] | undefined): SectionSpan[] {
  if (!copies?.length) return sites;
  return [...sites, ...copies.map((span): SectionSpan => ({ key: span.key, refAt: span.refAt, refLen: span.refLen, kind: "copies", alleles: 0, cut: span.cut }))];
}

/** Which kind's colour a line shared by several sections takes. */
const KIND_RANK: Record<SectionKind, number> = { copies: 0, multiallelic: 1, nested: 2 };

/** How far along the strip half a roof runs, where a copies stretch is cut
    by the band's edge (the user, 2026-12-07: "if it continue off view you
    can draw like half or something of the triangle /"). */
export const HALF_ROOF_PX = 24;

/** A section narrower than this has one line, at its middle. */
export const SITE_EDGE_MIN_PX = 4;
/** Lines of different sites this near, or nearer, are one line. */
export const SITE_LINE_APART_PX = 1;
/** A section at least this wide says "3 alleles"; a narrower one "3". */
export const SITE_WORDS_MIN_PX = 48;
/** The count's letters (9 px monospace) and the room either side. */
const COUNT_CHAR_PX = 5.4;
const COUNT_PAD_PX = 1;
/** The least room between two counts (2 and 3 px until 2026-12-06: the
    user, "your not showing the number sometimes even though theres
    space": a "4" was left out 4 px from its neighbour). */
const COUNT_APART_PX = 2;

export interface SiteLine {
  key: string;
  kind: SectionKind;
  alleles: number;
  /** A copies stretch cut by the band's edge: the side with no line. Its
      one line is its other end; cut on both sides it has none. */
  open?: "left" | "right" | "both";
  /** The section on the band, in pixels: the site, without its anchors. */
  left: number;
  right: number;
  /** Where its lines are: its two edges, or its middle alone. */
  xs: number[];
}

/** Below a pixel a base a site keeps its lines, as a copies stretch does
    (the user, 2026-12-07: "multi and nested should go back to looking
    like nested and no shade", after "dupe in zoomedout dont need shade
    just draw their line boundry"). Until that night a site had none
    there. Off: only a copies stretch keeps its lines zoomed out. */
export const SITE_LINES_ZOOMED_OUT = true;

/** The lines of every site that reaches the band's pixels, left to right.
    `px` is where a base starts and `pxEnd` where the base before a place
    ends (linearAxis.ts: they differ where a gap is shown). */
export function siteLinesOf(sites: SectionSpan[], px: (bp: number) => number, pxEnd: (bp: number) => number, scale: number, width: number): SiteLine[] {
  const shown = scale >= 1 || SITE_LINES_ZOOMED_OUT ? sites : sites.filter((site) => site.kind === "copies");
  const ordered = [...shown].sort((a, b) => a.refAt - b.refAt || a.refLen - b.refLen);
  /* Each section's edges. A site's: where its left anchor ends and where
     its right anchor starts, so the room of an insertion at either end of
     the site (the gaps shown) is inside. A copies stretch's: its own first
     base's start and its last base's end. */
  const edges = ordered.map((site) =>
    site.kind === "copies"
      ? { left: px(site.refAt), right: pxEnd(site.refAt + site.refLen) }
      : { left: pxEnd(site.refAt), right: px(site.refAt + site.refLen) },
  );
  /* One line where several land together: each takes the place of the
     first within a pixel of it. */
  const all = edges.flatMap((edge, i) => [
    { i, side: "left" as const, x: edge.left },
    { i, side: "right" as const, x: edge.right },
  ]);
  all.sort((a, b) => a.x - b.x);
  let kept = -Infinity;
  for (const one of all) {
    if (Math.round(one.x) - Math.round(kept) <= SITE_LINE_APART_PX) edges[one.i][one.side] = kept;
    else kept = one.x;
  }
  const out: SiteLine[] = [];
  ordered.forEach((site, i) => {
    const { left, right } = edges[i];
    if (right < 0 || left > width) return;
    if (site.cut) {
      out.push({ key: site.key, kind: site.kind, alleles: site.alleles, left, right, xs: site.cut === "left" ? [right] : site.cut === "right" ? [left] : [], open: site.cut });
      return;
    }
    /* No room for two lines (a site with no base of the reference, or a
       narrow one): one line, at the middle. */
    out.push({ key: site.key, kind: site.kind, alleles: site.alleles, left, right, xs: right - left < SITE_EDGE_MIN_PX ? [(left + right) / 2] : [left, right] });
  });
  return out.sort((a, b) => a.left - b.left || a.right - b.right);
}

/** How near a site's line the pointer still means it, in pixels either
    side of the line's middle: a click there opens the site's card. */
export const SITE_LINE_HIT_PX = 2;

/** The multiallelic or nested site whose line the pointer is on, or null
    (the user, 2026-12-23: "nested/multi popup will only open if we click
    the boundry line or the triangle area above the ruler"). The nearest
    line within reach; where sites share a line, the narrowest of them, so
    a site inside another can be reached, as in the strip above the
    reference bar (RefBar.tsx). A copies stretch's line is no site's. */
export function siteLineAt(lines: SiteLine[], at: number): SiteLine | null {
  let best: SiteLine | null = null;
  let bestAway = Infinity;
  for (const line of lines) {
    if (line.kind === "copies") continue;
    for (const x of line.xs) {
      /* A line is drawn on the pixel after its rounded place. */
      const away = Math.abs(Math.round(x) + 0.5 - at);
      if (away > SITE_LINE_HIT_PX) continue;
      if (away < bestAway - 1e-6 || (Math.abs(away - bestAway) <= 1e-6 && best && line.right - line.left < best.right - best.left)) {
        best = line;
        bestAway = away;
      }
    }
  }
  return best;
}

/** Each place a line is drawn at, once, with its colour: nested's where
    sites of both kinds share it. Pixels, rounded. */
export function siteLineXs(lines: SiteLine[]): Array<{ x: number; kind: SectionKind }> {
  const at = new Map<number, SectionKind>();
  for (const line of lines) {
    for (const x of line.xs) {
      const place = Math.round(x);
      const there = at.get(place);
      if (there === undefined || KIND_RANK[line.kind] > KIND_RANK[there]) at.set(place, line.kind);
    }
  }
  return [...at].map(([x, kind]) => ({ x, kind })).sort((a, b) => a.x - b.x);
}

export interface SiteCount {
  key: string;
  kind: SectionKind;
  /** Its middle, and its words' width. */
  x: number;
  width: number;
  text: string;
}

/** The counts written above the reference bar: every site's, left to
    right, over the middle of its section (where its two lines meet), but
    one that would run into the count before it (the user: "always draw it
    unless theres not enough space"). */
export function siteCountsOf(lines: SiteLine[]): SiteCount[] {
  const out: SiteCount[] = [];
  let free = -Infinity;
  for (const line of lines) {
    const x = (line.left + line.right) / 2;
    /* "3 alleles" on a wide section; where that would run into the count
       before it, the number alone, before giving the count up (the user,
       2026-12-06: a number was missing where there was space for it). */
    const forms = line.right - line.left >= SITE_WORDS_MIN_PX ? [`${line.alleles} alleles`, `${line.alleles}`] : [`${line.alleles}`];
    for (const text of forms) {
      const width = text.length * COUNT_CHAR_PX + 2 * COUNT_PAD_PX;
      if (x - width / 2 < free) continue;
      out.push({ key: line.key, kind: line.kind, x, width, text });
      free = x + width / 2 + COUNT_APART_PX;
      break;
    }
  }
  return out;
}

/* ── A marker keeps to its side of a site's line ─────────────────────────
   The user, 2026-12-06: "only draw half of a marker if drawing the full
   marker overlaps into a multi or nested region? same for the other way,
   when a marker full drawing pass the boundry? maybe ... we just draw a
   tick |". So a marker (BarCanvas.tsx, a small triangle over the bar) is
   cut at the nearest line either side of it: a site's marker stays in its
   site's section, a plain one stays out of every section. Where under
   MARK_TICK_BELOW_PX of it would be left, or a plain marker's place is
   inside a section, a tick is drawn at its place instead. */

/** A marker cut to less than this many pixels is a tick. */
export const MARK_TICK_BELOW_PX = 2;
/** A line this near a marker's place is at its place. */
const SAME_PLACE_PX = 0.5;

export interface MarkCut {
  /** The stretch of the band the marker may be drawn in. */
  from: number;
  to: number;
  /** A tick instead, at `at`. */
  tick: boolean;
  at: number;
}

/** For one band's lines, where a marker at `x`, `half` wide either side,
    may be drawn. `site` is the key of the site the marker is in (its own
    lines do not cut it short of its section; a site with one line does not
    cut its own marker at all); none for a plain marker. A line is taken where it is
    drawn: half a pixel past its rounded place (SiteLinesLayer.tsx). */
export function markCutter(lines: SiteLine[]): (x: number, half: number, site?: string) => MarkCut {
  const byKey = new Map(lines.map((line) => [line.key, line] as const));
  const drawn = (x: number) => Math.round(x) + 0.5;
  /* Each line's place, and the side its section lies on: 1 to its right
     (a left edge), -1 to its left (a right edge), 0 for a site's one line. */
  const edges: Array<{ x: number; side: -1 | 0 | 1; key: string }> = [];
  const sections: Array<{ left: number; right: number }> = [];
  for (const line of lines) {
    if (line.xs.length === 2) {
      const [left, right] = [drawn(line.xs[0]), drawn(line.xs[1])];
      edges.push({ x: left, side: 1, key: line.key }, { x: right, side: -1, key: line.key });
      sections.push({ left, right });
    } else if (line.xs.length === 1) {
      edges.push({ x: drawn(line.xs[0]), side: 0, key: line.key });
    }
  }
  edges.sort((a, b) => a.x - b.x);
  sections.sort((a, b) => a.left - b.left);
  /* The furthest right any section reaches, among those starting at or
     before each. */
  const reach: number[] = [];
  sections.forEach((section, i) => reach.push(Math.max(section.right, i ? reach[i - 1] : -Infinity)));
  /* The first edge at or after a place. */
  const firstFrom = (place: number) => {
    let lo = 0;
    let hi = edges.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (edges[mid].x < place) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (x, half, site) => {
    const own = site !== undefined ? byKey.get(site) : undefined;
    let lo = -Infinity;
    let hi = Infinity;
    if (own && own.xs.length === 2) {
      lo = drawn(own.xs[0]);
      hi = drawn(own.xs[1]);
    }
    /* The nearest other line before its place, the nearest after it, and
       any at its place: the marker keeps to the side that line's section
       is not on. */
    const start = firstFrom(x - SAME_PLACE_PX + 1e-9);
    for (let i = start - 1; i >= 0; i--) {
      if (edges[i].key === site) continue;
      lo = Math.max(lo, edges[i].x);
      break;
    }
    let i = start;
    for (; i < edges.length && edges[i].x < x + SAME_PLACE_PX; i++) {
      const edge = edges[i];
      if (edge.key === site) continue;
      if (edge.side === 1) hi = Math.min(hi, edge.x);
      else if (edge.side === -1) lo = Math.max(lo, edge.x);
    }
    for (; i < edges.length; i++) {
      if (edges[i].key === site) continue;
      hi = Math.min(hi, edges[i].x);
      break;
    }
    /* A plain marker whose place is inside a section. */
    let inside = false;
    if (site === undefined && sections.length) {
      let a = 0;
      let b = sections.length;
      while (a < b) {
        const mid = (a + b) >> 1;
        if (sections[mid].left <= x - SAME_PLACE_PX) a = mid + 1;
        else b = mid;
      }
      inside = a > 0 && reach[a - 1] >= x + SAME_PLACE_PX;
    }
    const from = Math.max(lo, x - half);
    const to = Math.min(hi, x + half);
    return { from, to, tick: inside || to - from < MARK_TICK_BELOW_PX, at: Math.min(Math.max(x, lo), Math.max(lo, hi)) };
  };
}

/* ── A line stops short of a number ──────────────────────────────────────
   The user, 2026-12-06 night: "make the number of insertion, etc appear
   above the nested and multi lines". The lines are one drawing over every
   row's canvas, so a line ran through an insertion's "+3" or a deletion's
   size. Now each row says where it wrote words (BarCanvas.tsx), and a line
   that would run through some stops a pixel short of them and goes on a
   pixel after: the number is whole, on its own ground. */

/** Where a row wrote words, in pixels: of its canvas as BarCanvas says it,
    of the lane as SiteLinesLayer takes it. */
export interface WordBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The room a line leaves clear round it, each side and above and
      below; WORD_PAD_PX when not given. None round a marker, so a line
      meets its edges and reads as passing under it (the user, 2026-12-09:
      "make the nest/multi/dupe lines under the markers"). */
  pad?: number;
}
/** The room left clear round words, each side and above and below. */
export const WORD_PAD_PX = 1;

/** Where a line is drawn: on its rounded place's middle (SiteLinesLayer). */
const drawnAt = (x: number) => Math.round(x) + 0.5;
const crosses = (word: WordBox, at: number) => at >= word.left - (word.pad ?? WORD_PAD_PX) && at <= word.right + (word.pad ?? WORD_PAD_PX);

/** The words some line would run through; the rest break nothing. */
export function wordsOnLines(words: WordBox[], lines: SiteLine[]): WordBox[] {
  if (!words.length || !lines.length) return [];
  const places = lines.flatMap((line) => line.xs.map(drawnAt));
  return words.filter((word) => places.some((at) => crosses(word, at)));
}

/** A line down a lane `height` tall, at `x`: the stretches of it that are
    drawn, top to bottom, with the words it would cross left clear. */
export function lineStretches(x: number, height: number, breaks: WordBox[]): Array<[number, number]> {
  const at = drawnAt(x);
  const cuts = breaks
    .filter((word) => crosses(word, at))
    .map((word): [number, number] => [word.top - (word.pad ?? WORD_PAD_PX), word.bottom + (word.pad ?? WORD_PAD_PX)])
    .sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  let from = 0;
  for (const [top, bottom] of cuts) {
    if (top > from) out.push([from, Math.min(top, height)]);
    from = Math.max(from, bottom);
    if (from >= height) break;
  }
  if (from < height) out.push([from, height]);
  return out;
}
