import { sessionComparison } from "./pangenomeSession";
import { siteConfig } from "./siteConfig";

// The legacy store uses IDs as path segments. A file or URL must not be
// able to select a parent path or a different bundle's child.
function checkId(id: string) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error("Invalid session or bundle ID");
  }
}

async function bundleStore(id: string) {
  if (siteConfig.sessionProvider !== "firebase")
    throw new Error("Remote sessions are disabled");
  checkId(id);
  return import("./firebaseBundles");
}

export async function saveBundle(id: string, bundle: object) {
  return (await bundleStore(id)).writeBundle(id, bundle);
}

export async function deleteBundleSession(bundleId: string, sessionId: string) {
  checkId(sessionId);
  return (await bundleStore(bundleId)).deleteSession(bundleId, sessionId);
}

export async function onRetrieveSession(id: string) {
  if (siteConfig.sessionProvider !== "firebase") return null;
  try {
    const bundle = await (await bundleStore(id)).readBundle(id);
    if (!bundle?.sessionsInBundle) return null;

    // Normalize legacy sessions in memory. Merely opening a link or importing
    // a file must never rewrite the remote bundle.
    bundle.bundleId = id;
    for (const key of Object.keys(bundle.sessionsInBundle)) {
      const session = bundle.sessionsInBundle[key];
      const state = session.state;
      const genome =
        state.genomeId || state.genomeName || state.name || state.id || null;
      // Keep the wire representation until restorePosition has loaded the
      // selected assembly. Inactive entries may use other chromosome maps.
      const regionSets = state.regionSets ?? [];
      // A saved list is independent of the active view. Older bundles
      // identified that view by index, including 0 for the first set.
      const index = state.regionSetViewIndex;
      const selected = state.regionSetView ?? state.selectedRegionSet ??
        (Number.isInteger(index) && index >= 0 ? regionSets[index] : null);
      // Firebase omits empty arrays. Normalize its wire format only here,
      // then apply the same allowlist as a downloaded session.
      const pangenome = !selected && state.pangenome && sessionComparison({
        genomeId: genome, customGenome: state.customGenome,
        pangenome: { layers: [], ...state.pangenome },
      });
      session.state = {
        ...state,
        genomeId: genome,
        genomeName: genome,
        viewInterval: state.viewInterval ?? null,
        chromosomes: state.chromosomes ?? null,
        metadataTerms: state.metadataTerms ?? [],
        regionSets,
        regionSetView: selected ?? null,
        trackLegendWidth: state.trackLegendWidth || 120,
        layout: {},
        highlights: state.highlights ?? [],
        darkTheme: state.darkTheme ?? false,
        title: state.title || "Untitled Session",
      };
      if (pangenome) session.state.pangenome = pangenome;
      else delete session.state.pangenome;
    }
    return bundle;
  } catch (error) {
    console.error("Failed to retrieve session bundle", error);
    return null;
  }
}
