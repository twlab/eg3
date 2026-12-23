import DisplayedRegionModel from "wuepgg3-track/src/models/DisplayedRegionModel";
import RegionSet from "wuepgg3-track/src/models/RegionSet";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { calculationWindows } from "./trackCalculation";
import { sessionPosition } from "./sessionPosition";

export function calculationScope(
  config: Pick<GenomeConfig, "genome" | "navContext" | "defaultRegion">,
  session: Pick<BrowserSession, "selectedRegionSet" | "userViewRegion" | "viewRegion" | "overrideViewRegion" | "regionSets">,
  scope: string,
) {
  const wholeSet = scope !== "view";
  const set = wholeSet ? session.regionSets.find(s => "set:" + s.id === scope) : session.selectedRegionSet;
  if (wholeSet && !set) return [];
  const regions = set && RegionSet.deserialize(set);
  if (regions && regions.genomeName !== config.genome.getName()) return [];
  const context = regions ? regions.makeNavContext() : config.navContext;
  const position = set ? session.userViewRegion ?? session.viewRegion : sessionPosition(session) || config.defaultRegion;
  let view: DisplayedRegionModel;
  if (wholeSet || (set && !position)) {
    view = new DisplayedRegionModel(context);
  } else {
    if (!position) return [];
    const interval = context.parse(position);
    if (!interval || interval.getLength() <= 0) return [];
    view = new DisplayedRegionModel(context, ...interval);
  }
  // Use segments in genomic coordinates even for a reversed or repeated window.
  const loci = view.getFeatureSegments(false).map(segment => segment.getLocus());
  if (loci.some(locus => {
    const chromosome = config.genome.getChromosome(locus.chr);
    return !chromosome || locus.start < 0 || locus.end > chromosome.getLength();
  })) return [];
  return calculationWindows(loci);
}
