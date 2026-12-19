import { useSelector } from "react-redux";
import type { GenomeCoordinate, ITrackModel } from "wuepgg3-track";
import { selectCurrentSession, sessionPosition } from "../sessionPosition";

export interface SessionData {
  title: string | null;
  genomeName: string;
  /** Initial selection or the most recent position, using the viewRegion input format. */
  viewRegion: GenomeCoordinate | null;
  userViewRegion: GenomeCoordinate | null;
  tracks: ITrackModel[];
}

/**
 * Hook to access the current assembly, position, tracks and title.
 * Returns null if no session is active.
 * Automatically triggers re-render when these values change.
 */
export function useSessionData(): SessionData | null {
  const currentSession = useSelector(selectCurrentSession);

  if (!currentSession) {
    return null;
  }

  return {
    title: currentSession.title,
    genomeName: currentSession.genomeId,
    viewRegion: sessionPosition(currentSession),
    userViewRegion: currentSession.userViewRegion,
    tracks: currentSession.tracks,
  };
}
