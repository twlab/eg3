import { useRef, useState, useSyncExternalStore } from "react";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { useStore } from "react-redux";
import type { RootState } from "@/lib/redux/createStore";
import {
  type BrowserSession,
  selectCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import { openOnlineSession } from "@/lib/openOnlineSession";
import {
  deleteOnline,
  exportOwnerFile,
  readOwnerFile,
  saveOnline,
  savedView,
  sessionMessage,
  subscribeViews,
  viewerLink,
} from "@/lib/onlineSessions";
import { shareableView } from "@/lib/shareableView";

const button =
  "rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700";
const primary =
  "rounded bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50";

export function OpenOwnerKey() {
  const input = useRef<HTMLInputElement>(null);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openFile = async (file: File) => {
    setError("");
    if (file.size > 4096 || !file.name.endsWith(".eg3key")) {
      setError("Choose a private .eg3key file.");
      return;
    }
    setBusy(true);
    try {
      const key = readOwnerFile(await file.text());
      await openOnlineSession(dispatch, store.getState, key);
    } catch (reason) {
      setError(sessionMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <input
        hidden
        ref={input}
        type="file"
        accept=".eg3key"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void openFile(file);
        }}
      />
      <button
        type="button"
        disabled={busy}
        className="text-sm text-blue-700 underline dark:text-blue-300"
        onClick={() => input.current?.click()}
      >
        {busy ? "Opening…" : "Open with owner key"}
      </button>
      {error && (
        <p className="mt-1 text-sm text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export default function OnlineSessionPanel() {
  const session = useAppSelector(selectCurrentSession);
  return session ? <OnlineView key={session.id} session={session} /> : null;
}

function OnlineView({ session }: { session: BrowserSession }) {
  const saved = useSyncExternalStore(subscribeViews, () =>
    savedView(session.id),
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const owner = saved && "ownerToken" in saved;
  const link = saved && viewerLink(saved);
  const omitted =
    shareableView(session).tracks.length !== session.tracks.length;

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setFeedback("");
    setError("");
    setConfirmDelete(false);
    try {
      await action();
      setFeedback(success);
    } catch (reason) {
      setError(sessionMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  function downloadKey() {
    if (!saved || !owner) return;
    const file = new Blob([exportOwnerFile(saved)], {
      type: "application/octet-stream",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = `eg3-${saved.id}.eg3key`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <section className="space-y-3 rounded-lg border border-gray-200 p-3 text-primary dark:border-gray-700 dark:text-dark-primary">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider">
          {owner
            ? "Online session"
            : saved
              ? "Shared with you"
              : "Share a saved session"}
        </h2>
        <p className="mt-1 text-sm">
          {owner
            ? "Download your private owner key before leaving or reloading. You’ll need it to update or delete this session. Lost keys cannot be recovered."
            : saved
              ? "You have a local copy. Saving it online creates a separate session."
              : "Save a snapshot and get a viewer link. Changes stay local until you update the online session."}
        </p>
      </div>
      {saved && link && (
        <div className="space-y-2">
          <p className="text-xs">
            Version {saved.version} · Expires{" "}
            {new Date(saved.expiresAt * 1000).toLocaleString()}
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Viewer link"
              readOnly
              value={link}
              className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 font-mono text-xs dark:border-gray-600"
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={async () => {
                setError("");
                try {
                  await navigator.clipboard.writeText(link);
                  setFeedback("Viewer link copied.");
                } catch {
                  setFeedback("Select the viewer link and copy it manually.");
                }
              }}
            >
              Copy viewer link
            </button>
          </div>
          {owner && (
            <button type="button" className={primary} onClick={downloadKey}>
              Download owner key
            </button>
          )}
        </div>
      )}
      <p className="text-xs text-gray-600 dark:text-gray-300">
        Anyone with the viewer link can read the saved tracks and URLs. Check
        for private data or access tokens before saving.
        {omitted && " Tracks that use local files are omitted."}
        {session.customGenome &&
          " Viewers must install the same custom genome first."}
      </p>
      {confirmDelete && owner ? (
        <div className="space-y-2">
          <p className="text-sm">
            Delete the online session and disable its viewer link? Local copies
            will remain.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button + " text-red-700 dark:text-red-300"}
              onClick={() =>
                run(
                  () => deleteOnline(saved),
                  "Online session deleted. Your local copy is unchanged.",
                )
              }
            >
              Confirm delete
            </button>
            <button
              type="button"
              className={button}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={owner ? button : primary}
            disabled={busy}
            onClick={() =>
              run(
                () => saveOnline(session, saved),
                owner
                  ? "Online session updated."
                  : "Saved online. Download your private owner key now.",
              )
            }
          >
            {busy
              ? "Working…"
              : owner
                ? "Update online"
                : saved
                  ? "Save a new copy online"
                  : "Save online"}
          </button>
          {owner && (
            <button
              type="button"
              className={button + " text-red-700 dark:text-red-300"}
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Delete online
            </button>
          )}
          <OpenOwnerKey />
        </div>
      )}
      {feedback && (
        <p className="text-sm" role="status">
          {feedback}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
