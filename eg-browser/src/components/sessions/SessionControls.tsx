import { ChevronRightIcon, CloudIcon, FolderIcon, UserCircleIcon } from "@heroicons/react/24/outline";
import "./sessions.css";

export default function SessionControls({
  account,
  currentSession,
  linked,
  savedRemotely,
  sessionCount,
  localPanelOpen,
  onOpenLocal,
  onOpenAccount,
}: {
  account: "disabled" | "guest" | "signed-in";
  currentSession: { title: string } | null;
  linked: boolean;
  savedRemotely: boolean;
  sessionCount: number;
  localPanelOpen: boolean;
  onOpenLocal: () => void;
  onOpenAccount: () => void;
}) {
  const accountButton = account !== "disabled" && (
    <button
      type="button"
      className="eg-session-account"
      onClick={onOpenAccount}
      aria-haspopup="dialog"
    >
      <UserCircleIcon className="size-5" />
      {account === "signed-in" ? "My sessions" : "Sign in"}
    </button>
  );

  if (account === "signed-in" || localPanelOpen) return accountButton;

  if (!currentSession) {
    return (
      <>
        {accountButton}
        <button type="button" className="eg-session-picker" onClick={onOpenLocal}>
          Previous sessions
          <span className="eg-session-badge">{sessionCount}</span>
          <ChevronRightIcon width={14} aria-hidden="true" />
        </button>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        className="flex items-center gap-1 rounded px-2 py-1 text-sm hover:bg-gray-100 dark:hover:bg-gray-700"
        title={
          linked
            ? "Online session • Your changes stay local until you save"
            : savedRemotely
              ? "Saved remotely • Manage sessions"
              : "Local session • Save or switch sessions"
        }
        aria-label={
          linked ? "Sessions (online)" : savedRemotely ? "Sessions (saved remotely)" : "Sessions"
        }
        onClick={onOpenLocal}
      >
        {linked || savedRemotely ? (
          <CloudIcon className="size-5 shrink-0 text-green-600 dark:text-green-300" />
        ) : (
          <FolderIcon className="size-5 shrink-0" />
        )}
        <span className="max-w-24 truncate xl:max-w-40">
          {currentSession.title || "Sessions"}
        </span>
      </button>
      {accountButton}
    </>
  );
}
