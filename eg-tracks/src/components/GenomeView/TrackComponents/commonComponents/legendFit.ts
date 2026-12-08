/* ══════════════════════════════════════════════════════════════════════════
   How a legend panel's words are sized and wrapped (PLAN-tracks-gaps.md
   stage 2, in eg3/claude-memory; the mock diagrams/tracks-mock).

   A track's legend is one glass panel, the whole of its cell in the legend
   column (TrackLegend.tsx). Since 2026-12-08 its words are as the original
   legend's label was (the user: "change the font and font size back to the
   original"; "dont vertically center it, make it start at top like
   before"): the page's own font, x-small (10 px) on every panel, the lines
   from the panel's top. That font is not monospace, so a line is wrapped by
   its measured width. From 2026-12-02 until then the words were monospace
   and filled the panel, the largest letters that fit from 9.5 to 13 px,
   the lines centred top to foot; the sizing still runs, between two equal
   sizes.

   Pure: no DOM. How wide words are is the caller's (`measure`, measured
   on the page by LegendPanel.tsx legendMeasure); without one, as in the
   tests, a letter is `unit` of its size wide, as a monospace one.
   ══════════════════════════════════════════════════════════════════════════ */

/** One run of letters on a line: bold (a name), dim ("reverse"), or a chip
    (the reference's name on a round white ground). `room` is width kept
    free after it, for a control beside the words. */
export interface LegendPiece {
  text: string;
  bold?: boolean;
  dim?: boolean;
  chip?: boolean;
  room?: number;
  /** Its own colour: a matplot's track among its tracks. */
  color?: string;
}
export type LegendLine = LegendPiece[];

/** The words' size, in px: the original legend's x-small (TrackLegend.css
    before 2026-12-02), on every panel. */
export const LEGEND_SIZE = 10;
/** The smallest and the largest letters: one size since 2026-12-08 (9.5 and
    13 until then). */
export const LEGEND_MIN_SIZE = LEGEND_SIZE;
export const LEGEND_MAX_SIZE = LEGEND_SIZE;
/** A monospace letter's width per pixel of font size: Consolas'. The page
    measures its own (TrackLegend.tsx `monoUnit`). */
export const MONO_UNIT = 0.55;
/** The room at the words' left and right. */
export const LEGEND_PAD = 7;
/** The room an orb or a pin takes before the first line's words, at the
    smallest letters. */
export const LEGEND_LEAD = 12;
/** A chip's own padding, both sides together. */
export const CHIP_PAD = 6;
/** The words' box is the panel less this at each side. */
export const LEGEND_INSET = 2;

export interface FitOptions {
  /** The width the words have. */
  maxW: number;
  /** Whether an orb or a pin leads the first line. */
  led?: boolean;
  /** A monospace letter's width per pixel of size, where there is no
      `measure`. */
  unit?: number;
  /** How wide words are at a size, bold or not, in the panel's face. */
  measure?: (text: string, size: number, bold: boolean) => number;
}

export const stepOf = (size: number, unit = MONO_UNIT) => unit * size;
export const lineOf = (size: number) => size + 0.5;
/** Where a line's words start, from the words' box's left. */
export const leadOf = (n: number, led: boolean, size: number) =>
  n === 0 && led ? LEGEND_PAD + (LEGEND_LEAD * size) / LEGEND_MIN_SIZE : LEGEND_PAD;
/** How tall `count` lines are. */
export const tallOf = (count: number, size: number) => count * lineOf(size) + 2;

/** How wide words are: measured when the caller can, else a monospace
    letter's width each. */
export function textWidth(text: string, size: number, bold: boolean, { unit = MONO_UNIT, measure }: Pick<FitOptions, "unit" | "measure">): number {
  return measure ? measure(text, size, bold) : text.length * stepOf(size, unit);
}

/** The room on line `n` for its words. */
const roomOn = (n: number, size: number, { maxW, led = true }: FitOptions) => maxW - leadOf(n, led, size) - LEGEND_PAD;

/** Whether words fit line `n`: the first line measured bold, as its first
    word is. */
const fitsLine = (words: string, n: number, size: number, options: FitOptions) =>
  textWidth(words, size, n === 0, options) <= roomOn(n, size, options) + 1e-9;

/** A line's width, its lead and padding included. */
export function widthOf(line: LegendLine, n: number, size: number, options: Omit<FitOptions, "maxW">): number {
  const words = line.reduce(
    (sum, piece) => sum + textWidth(piece.text, size, !!piece.bold, options) + (piece.chip ? CHIP_PAD : 0) + (piece.room ?? 0),
    0,
  );
  return leadOf(n, options.led ?? true, size) + words + LEGEND_PAD;
}

/** Whether the lines fit a box `room` tall and `maxW` wide at this size. */
export function fitsBox(lines: LegendLine[], size: number, room: number, options: FitOptions): boolean {
  return (
    tallOf(lines.length, size) <= room + 1e-9 &&
    lines.every((line, n) => widthOf(line, n, size, options) <= options.maxW + 1e-9)
  );
}

/**
 * The largest size at which the lines `make(size)` gives fit a box `room`
 * tall: from the largest letters down by half a pixel. The lines wrap by the
 * size, so larger letters may take more lines. The smallest size when none
 * fits: the caller cuts the lines then (`cutLines`).
 */
export function fillSize(make: (size: number) => LegendLine[], room: number, options: FitOptions): number {
  for (let size = LEGEND_MAX_SIZE; size > LEGEND_MIN_SIZE; size -= 0.5) {
    if (fitsBox(make(size), size, room, options)) return size;
  }
  return LEGEND_MIN_SIZE;
}

/**
 * A track's name as lines, wrapped by words: the first word, whose track it
 * is, bold. A word longer than a line is broken where the line ends, as the
 * column always broke a long name.
 */
export function nameLines(title: string, size: number, options: FitOptions): LegendLine[] {
  const words = title.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  for (let word of words) {
    const last = lines.length - 1;
    if (last >= 0 && fitsLine(`${lines[last]} ${word}`, last, size, options)) {
      lines[last] += ` ${word}`;
      continue;
    }
    /* On a line of its own, broken while it is wider than the line: the
       longest start of it that fits, a letter at the least. */
    while (!fitsLine(word, lines.length, size, options)) {
      let cut = 1;
      while (cut < word.length - 1 && fitsLine(word.slice(0, cut + 1), lines.length, size, options)) cut++;
      if (cut >= word.length) break;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    lines.push(word);
  }
  const first = words[0];
  const head = lines[0];
  /* The first word bold, as far as the first line holds it. */
  const bold = head.startsWith(first) ? first : head;
  return lines.map((line, n) =>
    n === 0 ? [{ text: bold, bold: true }, ...(line.length > bold.length ? [{ text: line.slice(bold.length) }] : [])] : [{ text: line }],
  );
}

/**
 * A region as lines: "chr6:32,452,098–" over "32,453,532"; a long contig,
 * or large letters, and the contig has a line to itself. `n0` is the line
 * of the panel the region starts on: 0 when a row's numbered pin leads it.
 */
export function rangeLines(contig: string, from: number, to: number, size: number, options: FitOptions, n0 = 1): LegendLine[] {
  const lo = from.toLocaleString("en-US");
  const hi = to.toLocaleString("en-US");
  const head = `${contig}:${lo}–`;
  return textWidth(head, size, false, options) <= roomOn(n0, size, options) + 1e-9
    ? [[{ text: head }], [{ text: hi }]]
    : [[{ text: `${contig}:` }], [{ text: `${lo}–` }], [{ text: hi }]];
}

/** The lines that fit a box `room` tall from `top` down, the last one left
    ending in "…" when some were cut. */
export function cutLines(lines: LegendLine[], size: number, room: number): LegendLine[] {
  const most = Math.max(1, Math.floor((room - 2 + 1e-9) / lineOf(size)));
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most);
  kept[most - 1] = [...kept[most - 1], { text: "…" }];
  return kept;
}

export interface Placed {
  size: number;
  lines: LegendLine[];
  /** The first line's top, from the panel's top. */
  top: number;
  /** How tall the lines are. */
  height: number;
}

/** Where the words start: the panel's top, the first line 2 px down
    (LegendWords adds 1), as the original legend's label sat at its cell's
    top (the user, 2026-12-08: "dont vertically center it, make it start at
    top like before"; centred from 2026-12-02 until then). */
export const WORDS_TOP = 1;

/**
 * A panel's words: at the one size (or the `size` given), from the panel's
 * top. `under` px are kept free below the words, for a control. Lines that
 * do not fit the panel are cut, the last kept one ending in "…".
 */
export function placeWords(
  make: (size: number) => LegendLine[],
  panelHeight: number,
  options: FitOptions & { under?: number; size?: number },
): Placed {
  const under = options.under ?? 0;
  const room = panelHeight - under;
  const size = options.size ?? fillSize(make, room - 4, options);
  const lines = cutLines(make(size), size, room);
  const height = tallOf(lines.length, size);
  return { size, lines, top: WORDS_TOP, height };
}
