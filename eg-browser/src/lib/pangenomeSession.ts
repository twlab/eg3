import type { BrowserSession } from "./redux/slices/browserSlice";
import { sessionPosition, sessionRegionLabel } from "./sessionPosition";
import { isComparison } from "../../../backend/api/pangenome.mjs";
import type { ComparisonView, LinkView } from "@/components/pangenome/sharedView";

// Keep loading the normal tracks even if a comparison is from a newer
// browser or belongs to another assembly. Never trust custom genome names.
export function sessionComparison(session: {
  genomeId: string;
  customGenome?: boolean | null;
  pangenome?: unknown;
}): ComparisonView | undefined {
  if (!session.customGenome && isComparison(session.pangenome, session.genomeId)) {
    return session.pangenome as ComparisonView;
  }
}

// The browser owns navigation. A saved graph can follow a new interval,
// but a pin or walk chosen at another locus cannot follow it.
export function comparisonAtPosition(view: ComparisonView, position: string): ComparisonView;
export function comparisonAtPosition(view: LinkView, position: string): LinkView;
export function comparisonAtPosition(view: LinkView, position: string): LinkView {
  if (view.position === position) return view;
  const { site, cpg, walk, density, ...settings } = view;
  return { ...settings, position, density: density && { metric: density.metric } };
}

// Export only the active chromosome view. The suspended graph may
// otherwise disclose a previous interval from outside a Region Set.
export function portableComparison(session: BrowserSession) {
  if (session.selectedRegionSet) return;
  const view = sessionComparison(session);
  if (!view) return;
  const position = sessionPosition(session);
  if (!position) return view;
  const current = comparisonAtPosition(view, sessionRegionLabel(position));
  if (current === view || isComparison(current, session.genomeId)) return current;
}
