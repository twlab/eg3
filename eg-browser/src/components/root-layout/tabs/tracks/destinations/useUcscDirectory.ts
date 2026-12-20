import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSessionId } from "@/lib/redux/slices/browserSlice";
import { connectUcscHub, selectUcscHubs } from "@/lib/redux/slices/hubSlice";
import { connectHub, hubId } from "@/lib/ucscConnection";
import { listUcscHubs, loadUcscHub, type UcscHub } from "@/lib/ucscPublicHubs";
import { searchUcscHubs } from "./publicHubSearch";

// Load the public directory once per panel. Matching happens locally, so
// typing does not send search terms, assembly names or track URLs to UCSC.
export function useUcscDirectory(genomes: string[], search: string, enabled = true, currentOnly = true) {
  const { push } = useNavigation();
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const loaded = useAppSelector(selectUcscHubs);
  const [registry, setRegistry] = useState<UcscHub[]>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState<{ id: string; message: string }>();
  const request = useRef<AbortController | null>(null);
  const scope = JSON.stringify(genomes);

  useEffect(() => {
    if (!enabled || registry || failed) return;
    const controller = new AbortController();
    listUcscHubs(controller.signal).then(
      hubs => { if (!controller.signal.aborted) setRegistry(hubs); },
      () => { if (!controller.signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [enabled, registry, failed]);

  useEffect(() => {
    setPending("");
    setError(undefined);
    return () => request.current?.abort();
  }, [scope, sessionId, enabled]);

  function cancelPending() {
    request.current?.abort();
    setPending("");
    setError(undefined);
  }

  async function open(hub: UcscHub, genome: string) {
    const id = hubId(hub.url, genome, "public");
    const show = () => push({ path: "choose-tracks", params: { id, expanded: "yes" } });
    cancelPending();
    if (loaded.some(item => item.id === id)) return show();
    const controller = new AbortController();
    request.current = controller;
    setPending(id);
    try {
      const result = await loadUcscHub(hub, genome, controller.signal);
      if (controller.signal.aborted) return;
      dispatch(connectUcscHub(connectHub(hub, genome, "public", result)));
      show();
    } catch (err) {
      if (!controller.signal.aborted) setError({
        id, message: err instanceof Error && !(err instanceof TypeError)
          ? err.message : "Could not read this hub through UCSC. Try again later.",
      });
    } finally {
      if (!controller.signal.aborted) setPending("");
    }
  }

  const sections = useMemo(() =>
    searchUcscHubs(registry ?? [], genomes, search, currentOnly),
    [registry, genomes, search, currentOnly]);
  const count = sections.reduce((sum, section) => sum + section.hubs.length, 0);
  return { ready: !!registry, failed, retry: () => setFailed(false), count, sections,
    loaded, pending, open, error, cancelPending };
}
