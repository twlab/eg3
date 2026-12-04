/* ══════════════════════════════════════════════════════════════════════════
   How a legend panel's words are sized and wrapped (PLAN-tracks-gaps.md
   stage 2, in eg3/claude-memory; the mock diagrams/tracks-mock).

   A track's legend is one glass panel, the whole of its cell in the legend
   column (TrackLegend.tsx). Its words are monospace and fill the panel: the
   largest letters that fit, from 9.5 to 13 px, the lines wrapped again at
   each size, the lines centred top to foot. A letter's width, a line's
   height and the room the orb takes all grow with the size.

   Pure: no DOM. The one thing read off the page is how wide a monospace
   letter is per pixel of font size (`unit`), which the caller measures.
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

/** The smallest and the largest letters, in px. */
export const LEGEND_MIN_SIZE = 9.5;
export const LEGEND_MAX_SIZE = 13;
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
  unit?: number;
}

export const stepOf = (size: number, unit = MONO_UNIT) => unit * size;
export const lineOf = (size: number) => size + 0.5;
/** Where a line's words start, from the words' box's left. */
export const leadOf = (n: number, led: boolean, size: number) =>
  n === 0 && led ? LEGEND_PAD + (LEGEND_LEAD * size) / LEGEND_MIN_SIZE : LEGEND_PAD;
/** How tall `count` lines are. */
export const tallOf = (count: number, size: number) => count * lineOf(size) + 2;

/** How many letters fit on line `n`. */
export function fitsOn(n: number, size: number, { maxW, led = true, unit = MONO_UNIT }: FitOptions): number {
  return Math.floor((maxW - leadOf(n, led, size) - LEGEND_PAD + 1e-9) / stepOf(size, unit));
}

/** A line's width, its lead and padding included. */
export function widthOf(line: LegendLine, n: number, size: number, { led = true, unit = MONO_UNIT }: Omit<FitOptions, "maxW">): number {
  const words = line.reduce(
    (sum, piece) => sum + piece.text.length * stepOf(size, unit) + (piece.chip ? CHIP_PAD : 0) + (piece.room ?? 0),
    0,
  );
  return leadOf(n, led, size) + words + LEGEND_PAD;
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
    if (last >= 0 && `${lines[last]} ${word}`.length <= fitsOn(last, size, options)) {
      lines[last] += ` ${word}`;
      continue;
    }
    /* On a line of its own, broken while it is longer than the line. */
    for (;;) {
      const most = Math.max(1, fitsOn(lines.length, size, options));
      if (word.length <= most) break;
      lines.push(word.slice(0, most));
      word = word.slice(most);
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
  return head.length <= fitsOn(n0, size, options)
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

/**
 * Words that fill their panel: the largest letters that fit it (or the
 * `size` given, when several panels share one), the lines centred between
 * the panel's top and its foot. `under` px are kept free below the words,
 * for a control. The size is chosen with 2 px of room over and under the
 * words; at the smallest letters they may come within 1 px of the edge
 * before a line is cut.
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
  return { size, lines, top: Math.max(1, (room - height) / 2), height };
}
