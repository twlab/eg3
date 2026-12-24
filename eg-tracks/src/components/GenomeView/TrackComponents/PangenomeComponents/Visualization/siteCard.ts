import type { LinearModel } from "./linearModel";
import type { CardContent } from "./Cards";
import { drawSiteGraph, siteGraphData } from "./siteGraph";
import { siteGraphRoom } from "./SiteGraphView";

/* ══════════════════════════════════════════════════════════════════════════
   A multiallelic or nested site's card: a row of options and the site
   drawn as a graph, each node once (SiteGraphView.tsx, siteGraph.ts), from the
   band's tally, with no row marked as any one walk's.

   Opened by a click only, and only on the site itself (the user,
   2026-12-23: "nested/multi popup will only open if we click the boundry
   line or the triangle area above the ruler remove hover"): on its roof in
   the strip above the reference bar (RefBar.tsx) or on one of its lines
   down the rows (LinearView.tsx, BarCanvas.tsx). Until then a hover on the
   roof showed it, and a row's marker inside the site opened it with that
   row's own allele marked.

   Until 2026-12-23 the card drew one row an allele (siteDrawing.tsx, which
   nothing draws now): the user, that day: "I do not want to draw all the
   possible alleles of the nested/multi inside the popup ... I want the
   nodes and its bp just drawn once".
   ══════════════════════════════════════════════════════════════════════════ */

/** What the card has round the drawing: its padding and the panel's
    edges; and over it, the panel's bar and the row of options. */
const CARD_SIDES = 30;
const CARD_OVER = 96;

/** The card of the site `key` (nestedMarks.ts SiteSpan), or null where the
    band has no tally of it or the reference does not read both its
    anchors. */
export function siteCardOf(model: LinearModel, key: string): CardContent | null {
  if (!model.sites.some((one) => one.key === key)) return null;
  const data = siteGraphData(model, key);
  if (!data) return null;
  const maxWidth = siteGraphRoom();
  /* As it opens, with no haplotype traced: the card is at least that
     drawing's size, where the window has the room. */
  const first = drawSiteGraph(data, { selected: [], lightable: data.inView, opened: [], node: null, merge: true }, maxWidth);
  return { title: "", fit: true, lines: [], groups: [], graph: { data, maxWidth }, width: Math.ceil(first.width) + CARD_SIDES, height: Math.ceil(first.height) + CARD_OVER };
}
