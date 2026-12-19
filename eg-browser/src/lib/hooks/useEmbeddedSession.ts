import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "react-redux";
import isEqual from "lodash/isEqual";
import {
  generateUUID, getGenomeConfig, GenomeHubManager, GenomeSerializer, readRemoteHub,
  type GenomeCoordinate, type HubTrack, type ITrackModel,
} from "wuepgg3-track";
import type { AppProps } from "../../App";
import type { RootState } from "../redux/createStore";
import { useAppDispatch } from "../redux/hooks";
import { createSession, selectCurrentSession, updateSession } from "../redux/slices/browserSlice";
import { addCustomTracksPool } from "../redux/slices/hubSlice";

const empty: HubTrack[] = [];

function useHub(url: string | undefined, genome: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => url && genome ? { url } : null, [url, genome, attempt]);
  const [result, setResult] = useState<{
    request: { url: string };
    tracks: HubTrack[];
    error?: string;
  }>();
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    readRemoteHub(request.url, signal).then(
      tracks => {
        if (!signal.aborted) setResult({
          request,
          tracks: tracks.map(track => ({ ...track, id: generateUUID(), isSelected: false })),
        });
      },
      () => {
        if (!signal.aborted) setResult({
          request, tracks: empty,
          error: "Could not load the data hub. Check the URL, CORS settings and track list.",
        });
      },
    );
    return () => controller.abort();
  }, [request]);
  // Never show the previous hub under a new URL or assembly, even for one render.
  const current = result?.request === request ? result : undefined;
  return {
    loading: !!request && !current,
    tracks: current?.tracks ?? empty,
    error: current?.error,
    retry: () => setAttempt(n => n + 1),
  };
}

export function useEmbeddedSession(props: AppProps, sessionId: string | null) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { genomeName, tracks, viewRegion } = props;
  const url = props.dataHub ?? props.dataHubUrl;
  const hub = useHub(url, genomeName);
  const region = (typeof viewRegion === "string" ? viewRegion : viewRegion?.genomeCoordinate) as GenomeCoordinate | undefined;
  const visible = useMemo(() => hub.tracks.filter(t => t.showOnHubLoad), [hub.tracks]);
  const last = useRef<{
    id: string;
    genome: string;
    region?: string;
    tracks?: ITrackModel[];
    visible: HubTrack[];
  } | null>(null);

  useEffect(() => {
    if (!genomeName) return;
    const previous = last.current;
    // Mount the initial rows together. Otherwise a fast response can arrive
    // while TrackManager is still drawing the initial inline tracks.
    if (hub.loading && !previous) return;
    const session = selectCurrentSession(store.getState());
    // A delayed reply must never populate a different session the user opened.
    if (previous && session?.id !== previous.id) return;
    const newGenome = previous?.genome !== genomeName;
    const newTracks = newGenome || previous?.visible !== visible || !isEqual(previous?.tracks, tracks);
    const newRegion = newGenome || previous?.region !== region;
    const useDefaults = !tracks?.length && !url;
    const needGenome = newGenome || (newTracks && useDefaults) || (newRegion && !region);
    const config = needGenome ? getGenomeConfig(genomeName) : null;
    const genome = !needGenome ? null : (config
      ? GenomeSerializer.serialize(config)
      : GenomeHubManager.getInstance().getGenomeFromCache(genomeName));
    if (newGenome && !genome) return;

    const id = session?.id ?? generateUUID();
    last.current = { id, genome: genomeName, region, tracks, visible };
    const initialTracks = useDefaults ? genome?.defaultTracks : tracks;
    const displayed = newTracks ? [
      ...(initialTracks ?? []).map(track => ({ ...track, id: track.id || generateUUID() })),
      ...visible,
    ] : undefined;
    if (!session && genome) {
      dispatch(createSession({
        id, genome: url ? { ...genome, defaultTracks: [] } : genome,
        viewRegion: region, additionalTracks: displayed,
      }));
      return;
    }
    if (!session) return;
    const position = region ?? genome?.defaultRegion ?? null;
    // RootLayout owns the outer dimensions. Resizing must not rewrite view history.
    if (newTracks || newRegion) {
      dispatch(updateSession({ id, changes: {
        ...(newGenome && { genomeId: genomeName }),
        ...(newRegion && { viewRegion: position, userViewRegion: position, overrideViewRegion: position }),
        ...(displayed && { tracks: displayed }),
      } }));
    }
  }, [dispatch, store, genomeName, tracks, region, visible, url, hub.loading]);

  // The session change resets the track table. Populate it afterwards.
  useEffect(() => {
    if (!sessionId || last.current?.id !== sessionId) return;
    dispatch(addCustomTracksPool(hub.tracks));
  }, [dispatch, sessionId, hub.tracks]);

  return {
    ...hub,
    noVisibleTracks: !!url && !!genomeName && !hub.loading && !hub.error && visible.length === 0,
  };
}
