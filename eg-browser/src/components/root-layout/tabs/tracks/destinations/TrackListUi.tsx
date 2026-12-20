import { memo, useCallback, useMemo } from "react";
import type { ITrackModel } from "wuepgg3-track";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { selectSavedDeleteTrackList } from "@/lib/redux/slices/hubSlice";
import { editViewTracks } from "@/lib/redux/thunk/trackList";
import { removedTracks } from "@/lib/trackList";
import TrackList from "./TrackList";

// A pinned list stays open during pan and zoom. Only redraw its rows when
// the tracks or genome change, or the user edits the search.
const MemoTrackList = memo(TrackList);

export default function TrackListUi() {
  const saved = useAppSelector(selectSavedDeleteTrackList);
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const displayed = session?.tracks;
  const removed = useMemo(() => removedTracks(saved, displayed ?? []), [saved, displayed]);
  const onChange = useCallback((tracks: ITrackModel[]) => {
    // Let selection and ordering reach rows still waiting for their first fetch.
    dispatch(editViewTracks(tracks.map(track =>
      track.changeConfigInitial ? track : { ...track, changeConfigInitial: true }
    )));
  }, [dispatch]);

  return session ? (
    <MemoTrackList
      key={session.id}
      genome={session.genomeId}
      displayed={session.tracks}
      removed={removed}
      onChange={onChange}
    />
  ) : null;
}
