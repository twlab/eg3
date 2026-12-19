import { sessionPosition } from "@/lib/sessionPosition";
import { DisplayedRegionModel, getGenomeConfig } from "wuepgg3-track";
import type { GenomeCoordinate, IHighlightInterval, ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { isLiveTrack, liveOptions } from "../../../backend/api/live/view.mjs";

type LiveTrack = Omit<ITrackModel, "metadata" | "isSelected">;
export interface LiveView {
  genomeId: string;
  viewRegion: GenomeCoordinate;
  tracks: LiveTrack[];
  highlights: Omit<IHighlightInterval, "tag">[];
}

// The alignment reader uses metadata.genome to fetch query coordinates.
// Rebuild just this public field from the approved track identity.
export function restoreLiveTrack(track: LiveTrack): ITrackModel {
  return { ...track, isSelected: false, metadata: track.genome ? { genome: track.genome } : {} };
}

export function liveTracks(session: BrowserSession) {
  const choices = [];
  for (const source of session.tracks) {
    const files = source.files;
    if (source.fileObj || (Array.isArray(files) ? files.length : files) || source.tracks?.length) continue;
    const { name, url, indexUrl, genome, querygenome, isText } = source;
    const type = source.type || source.filetype;
    const label = source.options?.label || source.label || name;
    const options = Object.fromEntries(
      Object.entries(source.options ?? {}).filter(([key, value]) =>
        liveOptions.includes(key) && ["string", "number", "boolean"].includes(typeof value)),
    );
    // Approve a source, not a row number. A replacement URL or label must
    // be reviewed again, even when a hub reuses an existing local track ID.
    const identity = { name, label, type, url, indexUrl, genome, querygenome, isText };
    const key = JSON.stringify([source.id, identity]);
    const track = { ...identity, options, flip: Boolean(source.flip ?? source.options?.flip) };
    if (isLiveTrack(track)) choices.push({ key, track });
  }
  return choices;
}

export function liveView(session: BrowserSession, approved: string[]): LiveView | null {
  const viewRegion = displayedPosition(session);
  if (!viewRegion || session.customGenome || session.selectedRegionSet) return null;
  const tracks = liveTracks(session).flatMap(({ key, track }) => {
    const index = approved.indexOf(key);
    return index === -1 ? [] : [{ ...track, id: index + 1 }];
  });
  return {
    genomeId: session.genomeId,
    viewRegion,
    tracks,
    highlights: (session.highlights ?? []).filter(h => h.display !== false)
      .map(({ start, end, color }) => ({ start, end, color, display: true })),
  };
}

// Match the main navigation bar, including the sequence edge at base zero.
export function displayedPosition(session: BrowserSession) {
  const config = getGenomeConfig(session.genomeId);
  if (!config || session.customGenome || session.selectedRegionSet) return null;
  try {
    const input = sessionPosition(session) || config.defaultRegion;
    const region = config.navContext.parse(input);
    if (!region) return null;
    return new DisplayedRegionModel(config.navContext, region.start, region.end)
      .currentRegionAsString() as GenomeCoordinate;
  } catch {
    return null;
  }
}

// Live snapshots keep their existing zero-based wire format.
export { navigationInput } from "wuepgg3-track/src/models/navigationInput";
