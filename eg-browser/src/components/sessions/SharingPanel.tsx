import { useState, useSyncExternalStore } from "react";
import {
  changeSharing,
  issuedLink,
  subscribeSessions,
  type SessionInfo,
  type Sharing,
} from "@/lib/accountSessions";
import { sessionMessage } from "@/lib/onlineSessions";

export const button =
  "rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:hover:bg-gray-700";
export const primary =
  "rounded bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50";
export const field =
  "min-w-0 rounded border border-gray-300 bg-transparent px-2 py-1.5 dark:border-gray-600";
export const danger = "text-sm font-medium text-red-700 dark:text-red-300";
export const accessLabel = {
  private: "Private",
  view: "View link",
  edit: "Edit link",
};

export function SharingPanel({
  session,
  onChange,
}: {
  session: SessionInfo;
  onChange(next: SessionInfo): void;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const link = useSyncExternalStore(subscribeSessions, () =>
    issuedLink(session),
  );
  async function update(access: Sharing) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await changeSharing(session, access);
      onChange(next);
      setNotice(
        access === "private"
          ? "The previous link is disabled."
          : "Copy the link before leaving this page.",
      );
    } catch (reason) {
      setError(sessionMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 border-t border-gray-200 pt-3 text-sm dark:border-gray-600">
      <p>
        Anyone with a link can see the saved tracks and URLs. An edit link also
        lets them update this session.
      </p>
      {session.access !== "private" && (
        <p className="font-medium">
          Creating a new link disables the old one. Making the session private
          disables all links. Existing copies remain.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => update("view")}
        >
          Create view link
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => update("edit")}
        >
          Create edit link
        </button>
        {session.access !== "private" && (
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => update("private")}
          >
            Make private
          </button>
        )}
      </div>
      {link && (
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Sharing link"
            className={field + " flex-1 font-mono text-xs"}
            readOnly
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setNotice("Link copied.");
              } catch {
                setNotice("Select the link and copy it manually.");
              }
            }}
          >
            Copy link
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className={danger}>
          {error}
        </p>
      )}
      {(notice || busy) && (
        <p className="text-xs" role="status">
          {busy ? "Updating sharing…" : notice}
        </p>
      )}
    </div>
  );
}
