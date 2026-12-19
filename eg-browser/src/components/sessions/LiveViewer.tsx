import { useEffect, useRef, useState } from "react";
import { PortalContext, EscapeHandlerContext } from "wuepgg3-track";
import { sessionGenome } from "@/lib/sessionOpen";
import Workspace, { type WorkspaceStart } from "./collaboration/Workspace";
import RequestAccess from "./collaboration/RequestAccess";
import { siteConfig } from "@/lib/siteConfig";
import AppProvider from "@/lib/redux/AppProvider";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, upsertSession, setCurrentSession, updateSession } from "@/lib/redux/slices/browserSlice";
import { LiveError, readRoom, type ViewerKey } from "@/lib/liveApi";
import { displayedPosition, navigationInput, restoreLiveTrack } from "@/lib/liveView";
import GenomeView from "../genome-view/GenomeView";
import GenomeErrorBoundary from "../genome-view/GenomeErrorBoundary";
import MouseFollowingTooltip from "../ui/tooltip/MouseFollowingTooltip";

const leave = () => window.location.replace(window.location.pathname);
const button = "rounded border border-slate-400 px-3 py-1 text-sm font-medium hover:bg-slate-100";

export default function LiveViewer({ viewer }: { viewer: ViewerKey | null }) {
  // Following alone never restores sign-in or persists a session.
  return <AppProvider storeConfig={{ storeId: "live-viewer", enablePersistence: false }}>
    <Follow viewer={viewer} />
  </AppProvider>;
}

function Follow({ viewer }: { viewer: ViewerKey | null }) {
  const dispatch = useAppDispatch();
  const session = useAppSelector(selectCurrentSession);
  const [collaboration, setCollaboration] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceStart>();
  const [notice, setNotice] = useState("");
  const [paused, setPaused] = useState(false);
  const [message, setMessage] = useState("Joining presentation…");
  const [ended, setEnded] = useState(!viewer ? "Invalid presentation link." : "");
  const [deadline, setDeadline] = useState(0);
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const escape = useRef<(() => void) | null>(null);
  const [mount, setMount] = useState(0);

  useEffect(() => {
    if (!deadline) return;
    const timer = setTimeout(() => setEnded("This presentation has expired."), deadline * 1000 - Date.now());
    return () => clearTimeout(timer);
  }, [deadline]);

  useEffect(() => {
    if (!viewer || paused || ended || workspace) return;
    const key = viewer;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 2000;
    let since: number | undefined;
    let previousTracks = "";
    const id = "live";
    async function poll() {
      try {
        const frame = await readRoom(key, since);
        if (cancelled) return;
        if (frame && (!since || frame.version > since)) {
          const { genomeId, viewRegion, tracks, highlights } = frame.view;
          const genome = await sessionGenome(genomeId);
          if (cancelled) return;
          if (!genome?.genome) {
            setEnded("This genome is unavailable on this site.");
            return;
          }
          const trackData = JSON.stringify([genomeId, tracks]);
          const region = navigationInput(viewRegion);
          const changes = {
            userViewRegion: region, viewRegion: region,
            highlights: highlights.map(h => ({ ...h, tag: "" })),
          };
          // A new selection can reuse an earlier row ID for a different
          // source. Rebuild the track caches on changes and on Resume, but
          // keep them for ordinary coordinate and highlight updates.
          if (previousTracks !== trackData) {
            const models = tracks.map((track, index) => ({
              ...restoreLiveTrack(track), id: index + 1,
            }));
            setMount(previous => previous + 1);
            dispatch(upsertSession({
              ...changes, id, genomeId, title: "", bundleId: null, tracks: models,
              regionSets: [], selectedRegionSet: null, metadataTerms: [], overrideViewRegion: null,
              createdAt: Date.now(), updatedAt: Date.now(),
            }));
            dispatch(setCurrentSession(id));
          } else {
            dispatch(updateSession({ id, changes }));
          }
          previousTracks = trackData;
          since = frame.version;
          setDeadline(frame.expiresAt);
          setCollaboration(frame.collaboration === true);
        }
        delay = 2000;
        setMessage("Following");
      } catch (e) {
        if (cancelled) return;
        if (e instanceof LiveError && [400, 401, 403, 404].includes(e.status)) {
          setEnded(e.message);
          return;
        }
        setMessage("Reconnecting…");
        delay = Math.min(15000, delay * 2);
      }
      if (!cancelled) timer = setTimeout(poll, delay);
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [viewer, dispatch, paused, ended, workspace]);

  if (workspace) return <Workspace {...workspace} close={reason => {
    setWorkspace(undefined);
    setPaused(false);
    setNotice(reason ?? "");
  }} />;
  const coordinate = session && displayedPosition(session);
  return <div className="eg-browser flex h-screen flex-col overflow-auto bg-white text-slate-900">
    <header className="flex flex-wrap items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-2">
      <strong className="mr-2 text-sm text-emerald-900" role="status">
        {ended || (paused ? "Paused · Exploring locally" : message)}
      </strong>
      {!ended && session && <>
        <span className="break-all font-mono text-sm">{session.genomeId} {coordinate && navigationInput(coordinate)}</span>
        {collaboration && siteConfig.accounts && viewer && <RequestAccess viewer={viewer} join={(sub, initial) => {
          setWorkspace({ identity: { id: viewer.id, sub }, initial });
        }} />}
        <button className={button + " ml-auto"} onClick={() => {
          if (paused) setMessage("Catching up…");
          setPaused(!paused);
        }}>{paused ? "Resume" : "Pause"}</button>
      </>}
      <button className={button} onClick={leave}>Leave</button>
    </header>
    {!ended && notice && <div className="co-notice" role="status">{notice}
      <button className="underline" onClick={() => setNotice("")}>Dismiss</button></div>}
    {session && !ended && (
      <EscapeHandlerContext.Provider value={escape}>
        <PortalContext.Provider value={portal}>
          <div className="relative" onPointerDownCapture={() => setPaused(true)}>
            <GenomeErrorBoundary onGoHome={leave}>
              <GenomeView key={mount} />
              <div ref={setPortal} className="pointer-events-none absolute inset-0 z-[9000]" />
            </GenomeErrorBoundary>
          </div>
          <MouseFollowingTooltip />
        </PortalContext.Provider>
      </EscapeHandlerContext.Provider>
    )}
  </div>;
}
