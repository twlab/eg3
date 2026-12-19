import {
  createContext, useContext, useEffect, useRef, useState, type ReactNode,
} from "react";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { getAccount } from "@/lib/accountAuth";
import { LiveError, startRoom, viewerLink } from "@/lib/liveApi";
import { liveTracks, liveView } from "@/lib/liveView";
import type { WorkspaceStart } from "@/components/sessions/collaboration/Workspace";
import { Publisher } from "@/lib/livePublisher";

interface Presentation {
  publisher: Publisher;
  sessionId: string;
  genome: string;
  approved: string[];
}

interface Controls {
  active: Presentation | null;
  busy: boolean;
  paused: boolean;
  signedIn: boolean;
  start: (keys: string[], collaboration: boolean) => void;
  error: string;
}

const LiveContext = createContext<Controls | null>(null);
export function useLiveControls() {
  return useContext(LiveContext);
}

function CopyLink({ link }: { link: string }) {
  const [message, setMessage] = useState("Copy link");
  return <button type="button" className="shrink-0 underline underline-offset-2"
    onClick={async () => {
      try {
        await navigator.clipboard.writeText(link);
        setMessage("Copied");
      } catch {
        setMessage("Copy from Go Live");
      }
      setTimeout(() => setMessage("Copy link"), 2200);
    }}>{message}</button>;
}

// Mounted above the Apps panel so closing the panel never stops presenting.
export function LivePresenter({ children, owner, enabled, collaborate }: {
  enabled: boolean;
  collaborate: (start: WorkspaceStart) => void;
  children: ReactNode;
  owner?: string;
}) {
  const session = useAppSelector(selectCurrentSession);
  const [active, setActive] = useState<Presentation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [failedEnd, setFailedEnd] = useState(false);
  const pending = useRef(false);
  const presenter = active?.publisher.room.owner;
  const canEnd = presenter === undefined || presenter === owner;
  const sameView = Boolean(active && session && owner === presenter &&
    session.id === active.sessionId && session.genomeId === active.genome &&
    !session.selectedRegionSet && !session.customGenome);
  const paused = Boolean(active && !sameView);

  function expire() {
    setActive(null);
    setFailedEnd(false);
    setError("");
    setExpired(true);
  }

  async function start(approved: string[], collaboration: boolean) {
    if (!session || pending.current) return;
    if (active) {
      if (sameView && !failedEnd) setActive({ ...active, approved });
      return;
    }
    const view = liveView(session, approved);
    if (!view) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setExpired(false);
    try {
      const room = await startRoom(view, owner, collaboration);
      if (collaboration && owner) {
        collaborate({
          room, identity: { id: room.id, sub: owner },
          initial: { role: "host", participants: [], view, version: room.version, expiresAt: room.expiresAt },
        });
        return;
      }
      const publisher = new Publisher(room, view, setError, expire);
      setActive({ publisher, sessionId: session.id, genome: session.genomeId, approved });
    } catch (e) {
      setError(e instanceof LiveError ? e.message : "Could not start. Check your connection and try again.");
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  async function end() {
    if (!active || pending.current || !canEnd) return;
    pending.current = true;
    setBusy(true);
    try {
      await active.publisher.end();
      setActive(null);
      setError("");
      setFailedEnd(false);
    } catch {
      setFailedEnd(true);
      setError("Updates stopped. Could not revoke the link. Check your connection and retry.");
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  useEffect(() => {
    if (!active) return;
    active.publisher.offer(sameView && session ? liveView(session, active.approved) : null);
  }, [active, sameView, session]);

  const publisher = active?.publisher;
  useEffect(() => {
    if (!publisher) return;
    const expires = setTimeout(() => {
      publisher.stop();
      expire();
    }, Math.max(0, publisher.room.expiresAt * 1000 - Date.now()));
    // A browser may discard a page before the request completes. The server
    // always enforces the deadline independently of the presenter's tab.
    const leave = () => {
      if (publisher.room.owner === undefined || getAccount()?.sub === publisher.room.owner) void publisher.end().catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => {
      clearTimeout(expires);
      window.removeEventListener("pagehide", leave);
      publisher.stop();
    };
  }, [publisher]);

  if (!enabled) return <>{children}</>;
  return <LiveContext.Provider value={{ active, busy, start, paused, error, signedIn: Boolean(owner) }}>
    {expired && (
      <div className="flex flex-wrap items-center justify-center gap-3 border-b bg-amber-50 px-3 py-1 text-sm text-amber-950">
        <span role="status">Your presentation ended. Start a new one in Apps → Go Live to share again.</span>
        <button className="underline" onClick={() => setExpired(false)}>Dismiss</button>
      </div>
    )}
    {active && (
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-rose-200 bg-rose-50 px-3 py-1 text-sm text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-50">
        <strong role="status" className="flex items-center gap-2">
          <span aria-hidden="true" className="size-2 rounded-full bg-rose-600" />
          {busy ? "Ending…" : failedEnd ? "Stopped" : paused ? "Presentation paused" : error ? "Live update delayed" : "Presenting"}
        </strong>
        {!canEnd ? "Sign in as the original presenter to resume or end."
          : error || (presenter !== owner ? "Sign out to resume your guest presentation, or end it here."
            : paused ? "Return to the original view to resume." : active.genome)}
        {!failedEnd && presenter === owner && <CopyLink link={viewerLink(active.publisher.room)} />}
        <button type="button" disabled={busy || !canEnd} onClick={end}
          className="rounded border border-rose-400 px-2 py-0.5 font-medium disabled:opacity-50 hover:bg-rose-100 dark:hover:bg-rose-900">
          {failedEnd ? "Retry end" : "End presentation"}
        </button>
      </div>
    )}
    {children}
  </LiveContext.Provider>;
}

const action = "rounded bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50";

export function GoLivePanel() {
  useMidSizeNavigationTab();
  const controls = useLiveControls();
  const session = useAppSelector(selectCurrentSession);
  if (!controls || !session) return null;
  const { active, paused } = controls;
  if (paused) return <p className="p-4 text-sm">This view is private. See the presentation bar above to resume or end.</p>;
  if (session.customGenome || session.selectedRegionSet) return <p className="p-4 text-sm">
    {session.customGenome
      ? "To present, choose a built-in genome or one from this site’s catalog."
      : "Exit Region Set View before presenting."}
  </p>;
  return <TrackPreview key={session.id + (active?.publisher.room.id ?? "")} controls={controls} />;
}

function TrackPreview({ controls }: { controls: Controls }) {
  const session = useAppSelector(selectCurrentSession)!;
  const { active, busy, error, start } = controls;
  const [editing, setEditing] = useState(false);
  const collaboration = editing && controls.signedIn && !active;
  const choices = liveTracks(session);
  const [selection, setSelection] = useState(() => active?.approved ?? choices.map(item => item.key));
  const selected = choices.filter(item => selection.includes(item.key)).map(item => item.key);
  const omitted = session.tracks.length - choices.length;
  const unchanged = active && selected.length === active.approved.length &&
    selected.every(key => active.approved.includes(key));
  const link = active && viewerLink(active.publisher.room);
  return <div className="space-y-3 p-4 text-sm">
    {active && link ? <>
      <div className="flex items-center justify-between">
        <label className="font-semibold" htmlFor="live-link">Viewer link</label>
        <CopyLink link={link} />
      </div>
      <input id="live-link" className="w-full rounded border border-gray-400 px-2 py-1.5"
        value={link} readOnly autoFocus onFocus={e => e.target.select()} />
      <p>Anyone with this link can follow until {new Date(active.publisher.room.expiresAt * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.
        {" "}Keep this tab open. The link expires early if the tab loses contact for 30 minutes.</p>
      <p>Click <strong>End presentation</strong> in the top bar to revoke the link.</p>
    </> : <>
      {controls.signedIn && <div role="group" aria-label="Go Live mode" className="flex gap-1">
        <button className="co-btn" aria-pressed={!editing} disabled={busy} onClick={() => setEditing(false)}>Presentation</button>
        <button className="co-btn" aria-pressed={editing} disabled={busy} onClick={() => setEditing(true)}>Collaboration</button>
      </div>}
      {collaboration
        ? <p>Work in a temporary copy for up to four hours. You control the region and approve signed-in editors who can add and change shared tracks.</p>
        : <p>Present your location, visible highlights and selected tracks for up to four hours. You can stay on one region while you talk.</p>}
      <p>Anyone with the link can see these track names and URLs. Choose only tracks you can share.</p>
    </>}
    <fieldset className="min-w-0">
      <legend className="mb-1 font-semibold">Tracks to share ({selected.length})</legend>
      <div className="max-h-56 divide-y divide-gray-200 overflow-y-auto rounded border border-gray-300 dark:divide-gray-700 dark:border-gray-600">
        {choices.map(({ key, track }) => <label key={key} className="flex items-start gap-2 p-2 hover:bg-gray-50 dark:hover:bg-gray-800">
          <input type="checkbox" className="mt-1" checked={selection.includes(key)}
            onChange={e => setSelection(e.target.checked ? [...selection, key] : selection.filter(item => item !== key))} />
          <span className="min-w-0 break-words">{track.label || track.type}
            {track.label && track.label !== track.name && <small> ({track.name})</small>}
            {[track.url, track.indexUrl].map((url, i) => url && <span className="block break-all text-xs opacity-80" key={i}>{url}</span>)}
          </span>
        </label>)}
      </div>
    </fieldset>
    {omitted > 0 && <p>{omitted} unavailable. Local files, combined tracks and URLs with credentials or query strings stay private.</p>}
    {!collaboration && <p>New tracks stay private until you select them here and update the list.</p>}
    {error && !active && <p role="alert" className="text-red-600">{error}</p>}
    <button className={action} disabled={busy || !selected.length || Boolean(unchanged)} onClick={() => start(selected, collaboration)}>
      {active ? "Update shared tracks" : busy ? "Starting…" : collaboration ? "Start collaboration" : "Start presentation"}
    </button>
  </div>;
}
