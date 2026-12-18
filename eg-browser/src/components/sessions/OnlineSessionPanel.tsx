import { useState, useSyncExternalStore } from "react";
import { useStore } from "react-redux";
import { generateUUID } from "wuepgg3-track";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  type BrowserSession,
  selectCurrentSession,
  selectCurrentSessionId,
  setCurrentSession,
  updateSession,
  upsertSession,
} from "@/lib/redux/slices/browserSlice";
import { openOnlineSession } from "@/lib/openOnlineSession";
import {
  saveOnline,
  savedView,
  SessionError,
  sessionLink,
  sessionMessage,
  subscribeViews,
} from "@/lib/onlineSessions";
import { shareableView } from "@/lib/shareableView";

const button =
  "rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700";
const primary =
  "rounded bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50";
const field =
  "min-w-0 rounded border border-gray-300 bg-transparent px-2 py-1.5 dark:border-gray-600";

export default function OnlineSessionPanel() {
  const session = useAppSelector(selectCurrentSession);
  return session ? <OnlineView key={session.id} session={session} /> : null;
}

function OnlineView({ session }: { session: BrowserSession }) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const saved = useSyncExternalStore(subscribeViews, () =>
    savedView(session.id),
  );
  const [name, setName] = useState(session.title);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<unknown>();
  const conflict = error instanceof SessionError && error.status === 409;
  const expired =
    saved &&
    (saved.expiresAt * 1000 <= Date.now() ||
      (error instanceof SessionError && error.status === 404));
  const link = saved && !expired && sessionLink(saved);
  const omitted =
    shareableView(session).tracks.length !== session.tracks.length;

  async function run(action: () => Promise<void>, success = "") {
    setBusy(true);
    setFeedback("");
    try {
      await action();
      setError(undefined);
      setFeedback(success);
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const title = saved ? session.title : name.trim();
    await saveOnline({ ...session, title }, saved);
    if (title !== session.title) {
      dispatch(updateSession({ id: session.id, changes: { title } }));
    }
  }

  // Give the copy its own local ID so the original link remains available
  // in Switch Session, even when copying after an edit conflict.
  async function copyView() {
    const copy = {
      ...session,
      id: generateUUID(),
      title: session.title ? `Copy of ${session.title}` : "Session copy",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      bundleId: null,
    };
    await saveOnline(copy);
    dispatch(upsertSession(copy));
    if (selectCurrentSessionId(store.getState()) === session.id)
      dispatch(setCurrentSession(copy.id));
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setFeedback("Session link copied.");
    } catch {
      setFeedback("Select the session link and copy it manually.");
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-3 text-primary dark:border-gray-700 dark:text-dark-primary">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <h2 className="font-semibold uppercase tracking-wider">
          Guest session
        </h2>
        {saved && (
          <span>
            Version {saved.version} ·{" "}
            {expired
              ? "Link unavailable"
              : `Expires ${new Date(saved.expiresAt * 1000).toLocaleString()}`}
          </span>
        )}
      </div>
      {!saved && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Session name
          <input
            className={field + " flex-1"}
            disabled={busy}
            placeholder="Optional"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      {!expired && (
        <p className="text-sm">
          <strong>Anyone with the link can view and edit this session.</strong>{" "}
          {saved
            ? "Changes stay local until you update online. Updates keep the original expiry."
            : "The link expires after 90 days and cannot be revoked early."}
        </p>
      )}
      {link && (
        <div>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Session link"
              readOnly
              value={link}
              className={field + " flex-1 font-mono text-xs"}
              onFocus={(event) => event.target.select()}
            />
            <button
              type="button"
              disabled={busy}
              className={primary}
              onClick={copyLink}
            >
              Copy session link
            </button>
          </div>
          <p className="mt-1 text-xs">
            Keep this link to reopen the online session after you leave or
            reload.
          </p>
        </div>
      )}
      <p className="text-xs text-gray-600 dark:text-gray-300">
        Check track URLs for private data or access tokens before saving.
        {omitted && " Tracks that use local files are omitted."}
        {session.customGenome &&
          " Collaborators must install the same custom genome first."}
      </p>
      {error != null && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {sessionMessage(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!expired && !conflict && (
          <button
            type="button"
            className={saved ? button : primary}
            disabled={busy}
            onClick={() =>
              run(save, saved ? "Online session updated." : "Saved online.")
            }
          >
            {saved ? "Update online" : "Save online"}
          </button>
        )}
        {saved && !expired && (
          <button
            type="button"
            className={conflict ? primary : button}
            disabled={busy}
            onClick={() =>
              run(() => openOnlineSession(dispatch, store.getState, saved))
            }
          >
            Open latest version
          </button>
        )}
        {saved && (
          <button
            type="button"
            className={expired ? primary : button}
            disabled={busy}
            onClick={() => run(copyView)}
          >
            Save a new copy online
          </button>
        )}
      </div>
      {(busy || feedback) && (
        <p className="text-sm" role="status">
          {busy ? "Working…" : feedback}
        </p>
      )}
    </section>
  );
}
