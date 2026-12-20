import type { ITrackModel } from "wuepgg3-track";
import { rememberRemoved, removedTracks } from "../../trackList";
import type { AppDispatch, RootState } from "../createStore";
import { selectCurrentSession, updateCurrentSession } from "../slices/browserSlice";
import { selectSavedDeleteTrackList, updateSavedDeleteTrackList } from "../slices/hubSlice";

// Used only for edits in the viewer and Track List. Opening a different view,
// applying a live update or changing sessions must not populate Removed tracks.
export function editViewTracks(tracks: ITrackModel[]) {
  return (dispatch: AppDispatch, getState: () => RootState) => {
    const state = getState();
    const session = selectCurrentSession(state);
    if (!session) return;
    if (tracks.length < session.tracks.length) {
      const removed = removedTracks(session.tracks, tracks);
      dispatch(updateSavedDeleteTrackList(rememberRemoved(selectSavedDeleteTrackList(state), removed)));
    }
    dispatch(updateCurrentSession({ tracks }));
  };
}
