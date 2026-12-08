import { useSyncExternalStore } from "react";

import type { MarkGlyph } from "./barRaster";
import type { VariantKind } from "./bins";
import type { ChipKind } from "./chipKind";

/* ══════════════════════════════════════════════════════════════════════════
   The toolbar's "Show" switches (PLAN-show-switches.md in
   eg3/claude-memory; the user, 2026-12-07: "Add options there, to show
   variants or not. show Insertion, show nested, show multi, show delins,
   show snv, etc. Let user turn them off and on").

   A switch changes the drawing only: what a row marks, never what the
   row is. Nothing is fetched or aligned again, and the pointer still
   reads what is under it. A deletion has no switch: it is the white gap,
   where the row has no bases, and no mark that could be left out.

   One value for the whole view, as the base checks have (baseChecks.ts):
   a store the drawings watch, kept in the browser between visits.
   ══════════════════════════════════════════════════════════════════════════ */

export interface VariantShow {
  /** The master: off, nothing below is drawn; each keeps its own setting. */
  all: boolean;
  /** A substitution (the code's SNV): its chip, its tick. */
  snv: boolean;
  /** A delins (the code's MNV and deletion-insertion): its chips, its tick. */
  delins: boolean;
  /** An insertion: its triangle and size, its line zoomed out. */
  insertion: boolean;
  /** A multiallelic site: its lines, its roof, its markers. */
  multiallelic: boolean;
  /** A nested site: the same. */
  nested: boolean;
  /** A delins whose bases are the reference's reverse complement, which
      HGVS names an inversion (baseNames.ts, found from bases): its arrows
      and outline, its tick zoomed out (the user, 2026-12-08: "another
      option to show/hide delins reversed"). Not a stretch the graph
      itself reads on the other strand: that is what the row is, and is
      always drawn. */
  inversion: boolean;
}

export type ShowKey = Exclude<keyof VariantShow, "all">;
export const SHOW_KEYS: ShowKey[] = ["snv", "delins", "insertion", "multiallelic", "nested", "inversion"];

const STORE_KEY = "pgv.variantShow.1";

/** As the view starts: everything shown. */
export const defaultVariantShow = (): VariantShow => ({ all: true, snv: true, delins: true, insertion: true, multiallelic: true, nested: true, inversion: true });

/** What was kept, made whole: anything not a switch is as it starts. */
export function readVariantShow(kept: unknown): VariantShow {
  const start = defaultVariantShow();
  if (!kept || typeof kept !== "object") return start;
  const given = kept as Record<string, unknown>;
  const out = { ...start };
  for (const key of ["all", ...SHOW_KEYS] as Array<keyof VariantShow>) if (typeof given[key] === "boolean") out[key] = given[key] as boolean;
  return out;
}

function load(): VariantShow {
  /* A test sets the switches before the page draws (window.__pgvVariantShow). */
  const given = (globalThis as { __pgvVariantShow?: unknown }).__pgvVariantShow;
  if (given) return readVariantShow(given);
  try {
    const kept = globalThis.localStorage?.getItem(STORE_KEY);
    return kept ? readVariantShow(JSON.parse(kept)) : defaultVariantShow();
  } catch {
    return defaultVariantShow();
  }
}

let current: VariantShow | null = null;
const listeners = new Set<() => void>();

/** The switches as they are set. */
export function variantShow(): VariantShow {
  return (current ??= load());
}

export function setVariantShow(next: VariantShow): void {
  current = readVariantShow(next);
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(current));
  } catch {
    /* Not kept: the switches still work for this visit. */
  }
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The switches as they are set; the caller is drawn again when one changes. */
export function useVariantShow(): VariantShow {
  return useSyncExternalStore(subscribe, variantShow, variantShow);
}

/* ── What each switch covers ──────────────────────────────────────────── */

/** Is this switch on, the master with it? */
export const shown = (show: VariantShow, key: ShowKey): boolean => show.all && show[key];

/** Everything shown: nothing to leave out. */
export const allShown = (show: VariantShow): boolean => show.all && SHOW_KEYS.every((key) => show[key]);

/** A changed base's chip and letter (chipKind.ts): an SNV's by the SNV
    switch, an MNV's and a delins' paired bases by the delins switch. */
export const chipShown = (show: VariantShow, chip: ChipKind): boolean => shown(show, chip === "SNV" ? "snv" : "delins");

/** A variant of the zoomed-out list (bins.ts): its tick, its part of a
    stripe. A deletion has no switch. An inversion is asked about here
    only when it was found from bases: the graph's own is a block, never
    ticked or counted (bins.ts `counted`, barTiers.ts). */
export const kindShown = (show: VariantShow, kind: VariantKind): boolean =>
  kind === "SNV"
    ? shown(show, "snv")
    : kind === "MNV" || kind === "deletion-insertion"
      ? shown(show, "delins")
      : kind === "insertion"
        ? shown(show, "insertion")
        : kind === "inversion"
          ? shown(show, "inversion")
          : true;

/** A stretch drawn as a block (BarCanvas.tsx): one found from bases by its
    switch; one the graph reads on the other strand always. */
export const blockShown = (show: VariantShow | undefined, part: { byBases?: true }): boolean => !part.byBases || !show || shown(show, "inversion");

/** A site's lines and roof; a copies stretch has its switch in the base
    checks. */
export const siteShown = (show: VariantShow, kind: "multiallelic" | "nested" | "copies"): boolean => kind === "copies" || shown(show, kind);

/** A marker over a bar (barRaster.ts MarkGlyph). An insertion's by the
    insertion switch, at a site or not. One in a site's colour (changed
    bases inside the site) and a site's red deletion marker by their
    site's switch: they are drawn only because of the site. A copies
    stretch's marker has no switch here. */
export function markShown(show: VariantShow, glyph: Pick<MarkGlyph, "tone" | "kind">): boolean {
  if (glyph.tone === "insertion") return shown(show, "insertion");
  if (glyph.tone === "multiallelic" || glyph.tone === "nested") return shown(show, glyph.tone);
  if (glyph.tone === "deletion") return glyph.kind ? shown(show, glyph.kind) : true;
  return true;
}
