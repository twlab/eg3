import { type ReactNode, useState, useSyncExternalStore } from "react";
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
import { LegacyBundleSelect } from "./LegacyBundlePanel";
import { shareableView } from "@/lib/shareableView";

import { getAccount, subscribeAccount } from "@/lib/accountAuth";
import {
  accountView,
  saveAccountSession,
  subscribeSessions,
} from "@/lib/accountSessions";
import {
  SharingPanel,
  button,
  primary,
  field,
  accessLabel,
} from "./SharingPanel";

export default function OnlineSessionPanel({ children }: { children?: ReactNode }) {
  const session = useAppSelector(selectCurrentSession);
  const account = useSyncExternalStore(subscribeAccount, getAccount);
  return session ? (
    <OnlineView
      key={session.id + (account?.sub ?? "")}
      session={session}
      signedIn={Boolean(account)}
    >
      {children}
    </OnlineView>
  ) : null;
}

function OnlineView({
  session,
  signedIn,
  children,
}: {
  session: BrowserSession;
  signedIn: boolean;
  children?: ReactNode;
}) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const guest = useSyncExternalStore(subscribeViews, () =>
    savedView(session.id),
  );
  const linked = useSyncExternalStore(subscribeSessions, () =>
    accountView(session.id),
  );
  const saved = linked ?? guest;
  const owner = linked && "owner" in linked;
  const useAccount = Boolean(linked || (!guest && signedIn));
  const canWrite = !linked || owner || linked.access === "edit";
  const [sharing, setSharing] = useState(false);
  const [name, setName] = useState(session.title);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<unknown>();
  const conflict = error instanceof SessionError && error.status === 409;
  const expired =
    saved &&
    (saved.expiresAt * 1000 <= Date.now() ||
      (error instanceof SessionError && error.status === 404));
  const link = guest && !expired && sessionLink(guest);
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
    if (useAccount) await saveAccountSession({ ...session, title }, linked);
    else await saveOnline({ ...session, title }, guest);
    if (title !== session.title) {
      dispatch(updateSession({ id: session.id, changes: { title } }));
    }
  }

  // Give the copy its own local ID so the original link remains available
  // in Switch Session, even when copying after an edit conflict.
  async function copyView(privateCopy: boolean) {
    const copy = {
      ...session,
      id: generateUUID(),
      title: session.title ? `Copy of ${session.title}` : "Session copy",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      bundleId: null,
    };
    if (privateCopy) await saveAccountSession(copy);
    else await saveOnline(copy);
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
      <LegacyBundleSelect localId={session.id} />
      {signedIn && (
        <h3 className="break-words font-semibold">
          Current view · {session.genomeId}
          {saved && session.title && ` · ${session.title}`}
        </h3>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <h2 className="font-semibold uppercase tracking-wider">
          {linked
            ? owner
              ? "My session · " + accessLabel[linked.access]
              : linked.access === "view"
                ? "Shared with you · View only"
                : "Shared with you · Can edit"
            : useAccount
              ? "Private session"
              : "Guest session"}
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
      {useAccount && !expired && (
        <p className="text-sm">
          {!linked
            ? "Only you can open this session until you share it. Each save renews it for 365 days."
            : owner
              ? "Your changes stay local until you update online. Each save renews this session for 365 days."
              : canWrite
                ? "Updating online changes the shared session for everyone."
                : "Explore this local copy freely. Your changes won’t affect the shared session."}
        </p>
      )}
      {!useAccount && !expired && (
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
        {canWrite && !expired && !conflict && (
          <button
            type="button"
            className={saved && !signedIn ? button : primary}
            disabled={busy}
            onClick={() =>
              run(save, saved ? "Online session updated." : "Saved online.")
            }
          >
            {saved
              ? "Update online"
              : useAccount
                ? "Save privately"
                : "Save online"}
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
        {owner && !expired && !conflict && (
          <button
            type="button"
            aria-expanded={sharing}
            className={button}
            disabled={busy}
            onClick={() => {
              setSharing(!sharing);
              setFeedback("");
            }}
          >
            Manage sharing
          </button>
        )}
        {guest && (
          <button
            type="button"
            className={expired ? primary : button}
            disabled={busy}
            onClick={() => run(() => copyView(false))}
          >
            Save a new copy online
          </button>
        )}
        {saved && signedIn && (
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => run(() => copyView(true))}
          >
            Save a private copy
          </button>
        )}
        {children}
      </div>
      {sharing && owner && !expired && !conflict && (
        <SharingPanel session={linked} onChange={() => setFeedback("")} />
      )}
      {(busy || feedback) && (
        <p className="text-sm" role="status">
          {busy ? "Working…" : feedback}
        </p>
      )}
    </section>
  );
}
