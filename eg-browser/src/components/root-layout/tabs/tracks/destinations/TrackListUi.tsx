import { useMemo } from "react";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { selectSavedDeleteTrackList } from "@/lib/redux/slices/hubSlice";
import { editViewTracks } from "@/lib/redux/thunk/trackList";
import { removedTracks } from "@/lib/trackList";
import TrackList from "./TrackList";

export default function TrackListUi() {
  const saved = useAppSelector(selectSavedDeleteTrackList);
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const displayed = session?.tracks;
  const removed = useMemo(() => removedTracks(saved, displayed ?? []), [saved, displayed]);

  return session ? (
    <TrackList
      key={session.id}
      genome={session.genomeId}
      displayed={session.tracks}
      removed={removed}
      onChange={tracks => {
        // Let selection and ordering reach rows still waiting for their first fetch.
        dispatch(editViewTracks(tracks.map(track => ({ ...track, changeConfigInitial: true }))));
      }}
    />
  ) : null;
}
