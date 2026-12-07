import { useSyncExternalStore } from "react";

import { LIMITS, UNIT_ROWS } from "./copyStretch";
import type { CopyFilter, CopySettings, FilterRow, LimitName } from "./copyStretch";

/* ══════════════════════════════════════════════════════════════════════════
   The "Base checks" tool's settings (PLAN-copies-stretch.md in
   eg3/claude-memory; the user, 2026-12-07: "We are going to have another
   tool, clicking it opens a box and ... the user can enable/disable
   checks"; "this tool would only be for pangenome").

   Finding and drawing a variant read the graph alone. A base check reads
   bases on top of that, and each is the user's to switch: the two checks
   of a same-length bubble (baseNames.ts: an inversion by the reverse
   complement, an unchanged base inside), and the copies stretch
   (copyStretch.ts), with the limit it is found by.

   One value for the whole view, since the toolbar's box sets it and every
   window's drawing reads it: a store the drawings watch. A change makes a
   new object, so a memo that depends on it works the drawing out again;
   nothing is fetched again. Kept in the browser between visits.
   ══════════════════════════════════════════════════════════════════════════ */

export interface BaseChecks {
  copies: CopySettings;
  /** Check bubble base by base, HGVS's rule N3: two or more changed bases
      that are the reference's reverse complement are an inversion. */
  inversion: boolean;
  /** HGVS's rule N4: an unchanged base inside a same-length change names
      the changes apart. Off, the whole is one delins. */
  sameBase: boolean;
}

const STORE_KEY = "pgv.baseChecks.1";

const DEFAULT_LIMIT: LimitName = "trexplorer";

/** As the tool starts: every check on (the user, 2026-12-07: HGVS is the
    default, the tool changes it), the copies by TRExplorer's limit. */
export const defaultBaseChecks = (): BaseChecks => ({ copies: { on: true, limit: DEFAULT_LIMIT, filter: LIMITS[DEFAULT_LIMIT].filter }, inversion: true, sameBase: true });

/** A table's number as kept: a whole number of one or more, or none. */
const numberOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) : null);

/** What was kept, made whole: anything not as expected is the default's. */
function read(kept: unknown): BaseChecks {
  const start = defaultBaseChecks();
  const given = kept as Partial<BaseChecks> | null;
  /* A switch kept before it existed reads as it starts. */
  const switches = {
    inversion: typeof given?.inversion === "boolean" ? given.inversion : start.inversion,
    sameBase: typeof given?.sameBase === "boolean" ? given.sameBase : start.sameBase,
  };
  return { copies: readCopies(given?.copies, start.copies), ...switches };
}

function readCopies(copies: Partial<CopySettings> | undefined, start: CopySettings): CopySettings {
  if (!copies || typeof copies !== "object") return start;
  const on = typeof copies.on === "boolean" ? copies.on : start.on;
  if (copies.limit === "trexplorer" || copies.limit === "giab") return { on, limit: copies.limit, filter: LIMITS[copies.limit].filter };
  const rows = copies.filter?.rows;
  if (copies.limit !== "custom" || !Array.isArray(rows) || rows.length !== UNIT_ROWS.length) return { ...start, on };
  const filter: CopyFilter = {
    rows: rows.map((row: Partial<FilterRow> | null): FilterRow => ({ bases: numberOf(row?.bases), copies: numberOf(row?.copies) })),
    longest: numberOf(copies.filter?.longest) ?? LIMITS[DEFAULT_LIMIT].filter.longest,
  };
  return { on, limit: "custom", filter };
}

function load(): BaseChecks {
  /* A test sets the tool before the page draws (window.__pgvBaseChecks). */
  const given = (globalThis as { __pgvBaseChecks?: unknown }).__pgvBaseChecks;
  if (given) return read(given);
  try {
    const kept = globalThis.localStorage?.getItem(STORE_KEY);
    return kept ? read(JSON.parse(kept)) : defaultBaseChecks();
  } catch {
    return defaultBaseChecks();
  }
}

let current: BaseChecks | null = null;
const listeners = new Set<() => void>();

/** The tool as it is set. */
export function baseChecks(): BaseChecks {
  return (current ??= load());
}

export function setBaseChecks(next: BaseChecks): void {
  const made = read(next);
  /* The copies' setting keeps its object while nothing of it changes, so a
     switch of another check does not scan the copies again (copyStretch.ts
     keeps its work by this object). */
  const before = current?.copies;
  current = before && JSON.stringify(before) === JSON.stringify(made.copies) ? { ...made, copies: before } : made;
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(current));
  } catch {
    /* Not kept: the tool still works for this visit. */
  }
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The tool as it is set; the caller is drawn again when it changes. */
export function useBaseChecks(): BaseChecks {
  return useSyncExternalStore(subscribe, baseChecks, baseChecks);
}

/* ── The bubble checks' switches ──────────────────────────────────────── */

/** The inversion check switched. */
export const withInversion = (checks: BaseChecks, inversion: boolean): BaseChecks => ({ ...checks, inversion });

/** The same-base check switched. */
export const withSameBase = (checks: BaseChecks, sameBase: boolean): BaseChecks => ({ ...checks, sameBase });

/* ── The copies section's changes ─────────────────────────────────────── */

/** The copies check switched. */
export const withCopiesOn = (checks: BaseChecks, on: boolean): BaseChecks => ({ ...checks, copies: { ...checks.copies, on } });

/** A named limit taken, with its own table; "custom" keeps the table as it
    stands, for the user to change. */
export const withLimit = (checks: BaseChecks, limit: CopySettings["limit"]): BaseChecks => ({
  ...checks,
  copies: { ...checks.copies, limit, filter: limit === "custom" ? { rows: checks.copies.filter.rows.map((row) => ({ ...row })), longest: checks.copies.filter.longest } : LIMITS[limit].filter },
});

/** The longest unit a table starts with for its last row, "7 and longer",
    when the limit it came from looked for none that long: the usual upper
    end of a variable number tandem repeat's unit (English et al. 2024,
    "7-100 bp"). The user's to change. */
export const LONG_UNIT_START = 100;

/** A number of the table changed: the limit is then the user's own. A row
    given a number is looked for: the longest unit is raised to reach it,
    where a named limit had it shorter (GIAB's is four bases). */
export function withFilterNumber(checks: BaseChecks, row: number, field: keyof FilterRow, value: number | null): BaseChecks {
  const rows = checks.copies.filter.rows.map((one, k) => (k === row ? { ...one, [field]: value } : { ...one }));
  const reach = value === null ? 0 : row < UNIT_ROWS.length - 1 ? row + 1 : LONG_UNIT_START;
  return { ...checks, copies: { ...checks.copies, limit: "custom", filter: { rows, longest: Math.max(checks.copies.filter.longest, reach) } } };
}

/** The longest unit looked for changed. */
export function withLongest(checks: BaseChecks, longest: number): BaseChecks {
  return { ...checks, copies: { ...checks.copies, limit: "custom", filter: { rows: checks.copies.filter.rows.map((row) => ({ ...row })), longest: Math.max(1, Math.floor(longest)) } } };
}
