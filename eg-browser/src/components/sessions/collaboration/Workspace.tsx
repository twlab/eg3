import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Provider } from "react-redux";
import { EscapeHandlerContext, PortalContext, type GenomeCoordinate } from "wuepgg3-track";
import { getAccount, subscribeAccount } from "@/lib/accountAuth";
import { savePrivateCopy } from "@/lib/accountSessions";
import { call, changeShared, workspaceView, type Edit, type Identity, type Permission, type SharedState } from "@/lib/collaboration";
import { LiveError, viewerLink, writeRoom, type Room } from "@/lib/liveApi";
import { displayedPosition, navigationInput, type LiveView } from "@/lib/liveView";
import { createAppStore } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, setCurrentSession, updateSession, upsertSession } from "@/lib/redux/slices/browserSlice";
import GenomeView from "../../genome-view/GenomeView";
import GenomeErrorBoundary from "../../genome-view/GenomeErrorBoundary";
import MouseFollowingTooltip from "../../ui/tooltip/MouseFollowingTooltip";
import { SignIn } from "../AccountDialog";
import SharedTracks from "./SharedTracks";
import "./workspace.css";

export type WorkspaceStart = { identity: Identity; initial: SharedState; room?: Room };
type Props = WorkspaceStart & { close: (message?: string) => void };

export default function Workspace(props: Props) {
  // No persistence or shared store cache. Returning to the main Browser
  // restores the host's own open session, including every private track.
  const [{ store }] = useState(() => createAppStore({ enablePersistence: false }));
  return <Provider store={store}><WorkspaceContent {...props} /></Provider>;
}

function WorkspaceContent({ identity, initial, room, close }: Props) {
  const account = useSyncExternalStore(subscribeAccount, getAccount);
  const active = account?.sub === identity.sub;
  const host = initial.role === "host";
  const [state, setState] = useState(initial);
  const latest = useRef(initial);
  const [panel, setPanel] = useState<"tracks" | "people" | null>("tracks");
  const [message, setMessage] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const [ended, setEnded] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkFallback, setLinkFallback] = useState(false);
  const [explore, setExplore] = useState(false);
  const stopped = useRef(false);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const escape = useRef<(() => void) | null>(null);
  const dispatch = useAppDispatch();
  const session = useAppSelector(selectCurrentSession);
  const position = session && displayedPosition(session);
  const lastPosition = useRef(initial.view.viewRegion);
  const canvas = useRef<HTMLElement>(null);
  const navigating = useRef(false);
  // Resizing a track's horizontal scroll area can generate a synthetic pan.
  // Never send it as a host navigation event to everyone in the room.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let width = element.clientWidth;
    const resize = new ResizeObserver(() => {
      if (width !== element.clientWidth) {
        width = element.clientWidth;
        navigating.current = false;
      }
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, [active]);
  const [destination, setDestination] = useState("");
  const [mount, setMount] = useState(0);
  const count = state.role === "host" ? state.participants.filter(p => p.role === "pending").length : 0;

  function finish(reason: string) {
    stopped.current = true;
    setEnded(reason);
  }
  function accept(next: SharedState) {
    if (stopped.current) return;
    if (next.role !== initial.role) return finish("Your editing access has ended.");
    latest.current = next;
    if (room) room.version = next.version;
    setState(next);
    setOffline(false);
  }
  function failure(error: unknown, polling = false) {
    if (stopped.current) return;
    if (error instanceof LiveError) {
      if (error.status === 404) return finish("This collaboration has ended.");
      if (error.status === 403 && !host) return finish("The host ended your editing access.");
    }
    if (polling) setOffline(true);
    else setMessage(error instanceof LiveError ? error.message :
      "Could not confirm this change. Check the shared view before trying again.");
  }

  // Serialize navigation, track edits, check-ins and membership changes so
  // a delayed status response cannot resurrect a removed participant.
  function enqueue(work: () => Promise<void>, polling = false) {
    pending.current++;
    const result = queue.current.then(async () => {
      if (stopped.current || getAccount()?.sub !== identity.sub) return false;
      try {
        await work();
        return true;
      } catch (error) {
        failure(error, polling);
        return false;
      }
    }).finally(() => { pending.current--; });
    queue.current = result.then(() => {});
    return result;
  }

  async function submit(change: Edit | Permission, base = state.view) {
    const visible = change.action !== "navigate";
    if (visible) { setBusy(true); setMessage(""); }
    const result = await enqueue(async () => {
      accept(await changeShared(identity, base, change, latest.current));
    });
    if (visible) setBusy(false);
    return result;
  }

  useEffect(() => {
    if (!active || ended) return;
    const sync = () => {
      if (pending.current) return;
      void enqueue(async () => {
        const previous = latest.current;
        const next = await call(identity, { action: "status", since: previous.version }, previous);
        if (next.role !== "host" && next.role !== "editor") return finish("Your editing access has ended.");
        accept(next);
      }, true);
    };
    const timer = setInterval(sync, 2500);
    const checkIn = room && setInterval(() => {
      void enqueue(() => writeRoom(room, "check-in"), true);
    }, 300000);
    const wake = () => { if (!document.hidden) sync(); };
    const exit = () => {
      if (room && !stopped.current && getAccount()?.sub === identity.sub) {
        void writeRoom(room).catch(() => {});
      }
    };
    sync();
    window.addEventListener("pagehide", exit);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(timer);
      clearInterval(checkIn);
      window.removeEventListener("pagehide", exit);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [active, ended, identity, room]);

  useEffect(() => {
    const timer = setTimeout(() => finish("This collaboration has expired."), Math.max(0, initial.expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [initial]);

  // Apply remote tracks independently of the local navigation cursor.
  const previousTracks = useRef("");
  const view = state.view;
  useLayoutEffect(() => {
    const fresh = workspaceView(view);
    const signature = JSON.stringify(view.tracks);
    if (!previousTracks.current) {
      dispatch(upsertSession(fresh));
      dispatch(setCurrentSession(fresh.id));
    } else {
      const tracksChanged = signature !== previousTracks.current;
      const follow = !host && !explore;
      if (tracksChanged || follow) {
        dispatch(updateSession({ id: fresh.id, changes: {
          ...(tracksChanged && { tracks: fresh.tracks }),
          ...(follow && { viewRegion: fresh.viewRegion, userViewRegion: fresh.userViewRegion }),
        } }));
      }
      if (tracksChanged) setMount(n => n + 1);
    }
    previousTracks.current = signature;
  }, [view, host, explore, dispatch]);

  useEffect(() => {
    if (!active || !host || !position || position === lastPosition.current || ending || ended) return;
    const send = setTimeout(() => {
      if (!navigating.current) {
        const region = navigationInput(lastPosition.current);
        dispatch(updateSession({ id: "collaboration", changes: { viewRegion: region, userViewRegion: region } }));
        setMount(n => n + 1);
        return;
      }
      lastPosition.current = position;
      void submit({ action: "navigate", viewRegion: position }).then(ok => {
        if (!ok && position === lastPosition.current) {
          lastPosition.current = latest.current.view.viewRegion;
          const region = navigationInput(lastPosition.current);
          dispatch(updateSession({ id: "collaboration", changes: { viewRegion: region, userViewRegion: region } }));
        }
      });
    }, 500);
    return () => clearTimeout(send);
  }, [position, active, host, ending, ended]);

  async function leave() {
    if (ending) return;
    setEnding(true);
    const ok = await enqueue(async () => {
      if (room) await writeRoom(room);
      else await call(identity, { action: "leave" });
      stopped.current = true;
    });
    if (ok) close();
    else setEnding(false);
  }

  if (ended) return <div className="co-notice" role="status">{ended}
    <button className="co-btn" onClick={() => close(ended)}>{host ? "Back to browser" : "Back to following"}</button>
  </div>;
  if (!active) return <div className="co-notice">
    <p>Sign in with the original account to continue editing.</p>
    {!account && <div className="max-w-sm"><SignIn collaboration close={() => {}} /></div>}
    <button className="co-btn" onClick={() => close("Editing stopped.")}>Leave workspace</button>
  </div>;

  const label = navigationInput(position || view.viewRegion);
  return <div className="eg-browser co-workspace">
    <header className="co-bar">
      <strong className="co-title"><span />Collaboration</strong>
      <span className="co-role">{host ? "Host" : "Editor"}</span>
      <span>{view.genomeId}</span>
      {host && session ? <form onSubmit={event => {
        event.preventDefault();
        const region = destination.trim().replace(/,/g, "") as GenomeCoordinate;
        if (!destination.trim() || !displayedPosition({ ...session, userViewRegion: region })) {
          setMessage("Enter a valid genomic region."); return;
        }
        navigating.current = true;
        dispatch(updateSession({ id: session.id, changes: { viewRegion: region, userViewRegion: region } }));
        setDestination("");
      }} className="co-locus">
        <input aria-label="Shared region" className="region-button" placeholder={label}
          value={destination} onChange={e => setDestination(e.target.value)} />
        <button className="co-btn">Go</button>
      </form> : <span className="font-mono">{label}</span>}
      {!host && (explore ? <button className="co-btn primary" onClick={() => setExplore(false)}>Follow host</button>
        : <span className="text-xs">Following host</span>)}
      <div className="co-actions">
        {room && <button className="co-btn" onClick={async () => {
          try {
            await navigator.clipboard.writeText(viewerLink(room));
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch { setLinkFallback(true); }
        }}>{copied ? "Copied" : "Copy viewer link"}</button>}
        <button className="co-btn" onClick={() => setSaving(true)}>Save to My Sessions</button>
        <button className="co-btn" aria-pressed={panel === "tracks"}
          onClick={() => setPanel(panel === "tracks" ? null : "tracks")}>Shared tracks</button>
        {host && <button className="co-btn" aria-pressed={panel === "people"}
          onClick={() => setPanel(panel === "people" ? null : "people")}>People{count > 0 && <b className="co-count">{count}</b>}</button>}
        <button disabled={ending || busy} className="co-btn danger" onClick={leave}>
          {host ? "End collaboration" : "Leave editing"}
        </button>
      </div>
    </header>
    {linkFallback && room && <div className="co-notice"><input aria-label="Viewer link" className="w-full"
      readOnly value={viewerLink(room)} autoFocus onFocus={e => e.target.select()} />
      <button className="co-btn" onClick={() => setLinkFallback(false)}>Close</button></div>}
    {offline && <div className="co-notice" role="status">Connection lost. Reconnecting…</div>}
    {message && <div className="co-notice" role="status">{message}
      <button className="underline" onClick={() => setMessage("")}>Dismiss</button></div>}
    {saving && <SaveCopy identity={identity} view={view} close={() => setSaving(false)} saved={setMessage} />}
    <div className="co-body">
      <main ref={canvas} className="co-canvas"
        onPointerDownCapture={() => { if (host) navigating.current = true; else setExplore(true); }}
        onWheelCapture={() => { if (host) navigating.current = true; else setExplore(true); }}
        onKeyDownCapture={() => { if (host) navigating.current = true; else setExplore(true); }}>
        <EscapeHandlerContext.Provider value={escape}>
          <PortalContext.Provider value={portal}>
            <div className="relative">
              <GenomeErrorBoundary onGoHome={() => setMount(n => n + 1)}>
                <GenomeView key={mount} />
                <div ref={setPortal} className="pointer-events-none absolute inset-0 z-[9000]" />
              </GenomeErrorBoundary>
            </div>
            <MouseFollowingTooltip />
          </PortalContext.Provider>
        </EscapeHandlerContext.Provider>
      </main>
      {panel && <aside className="co-panel">
        <div className="co-section co-heading">
          <strong>{panel === "people" ? "People" : "Shared tracks"}</strong>
          <button className="co-icon" aria-label="Close panel" onClick={() => setPanel(null)}>×</button>
        </div>
        {panel === "people" && state.role === "host" ? <>
          <p className="co-help">Ask a viewer to choose <b>Request to edit</b>. Confirm their code directly before approving. Names are self-reported.</p>
          {!state.participants.length && <p className="co-help">No requests or editors yet.</p>}
          {state.participants.map(person => <div className="co-member" key={person.id}>
            <strong>{person.name}</strong>
            <p>{person.role === "pending" ? "Request" : "Editor"} · <code>{person.id}</code></p>
            <div>
              {person.role === "pending" && <button className="co-btn primary" disabled={busy}
                onClick={() => void submit({ action: "approve", id: person.id })}>Approve</button>}
              <button className="co-btn" disabled={busy}
                onClick={() => void submit({ action: "remove", id: person.id })}>{person.role === "pending" ? "Decline" : "Revoke"}</button>
            </div>
          </div>)}
        </> : <SharedTracks view={view} busy={busy || ending} submit={submit} />}
        <p className="co-help">Temporary workspace · Ends by {new Date(state.expiresAt * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
      </aside>}
    </div>
  </div>;
}

function SaveCopy({ identity, view, close, saved }: {
  identity: Identity; view: LiveView; close: () => void; saved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(view.genomeId + " collaboration");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onCancel={close} className="co-dialog">
    <h2 className="font-semibold">Save to My Sessions</h2>
    <form className="co-form" onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      try {
        await savePrivateCopy(workspaceView(view, title.trim()), identity.sub);
        saved("Saved a private copy in My Sessions.");
        close();
      } catch (error) {
        setError(error instanceof Error ? error.message : "Could not save this view.");
        setBusy(false);
      }
    }}>
      <p>Save a new private copy of the shared tracks and host’s region.</p>
      <label>Session name<input value={title} required maxLength={120} onChange={e => setTitle(e.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
      <div><button className="co-btn primary" disabled={busy || !title.trim()}>Save privately</button>
        <button type="button" disabled={busy} className="co-btn" onClick={close}>Cancel</button></div>
    </form>
  </dialog>;
}
