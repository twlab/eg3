import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useStore } from "react-redux";
import { UserCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { siteConfig } from "@/lib/siteConfig";
import {
  type EmailChallenge,
  getAccount,
  subscribeAccount,
  sendEmailCode,
  confirmEmailCode,
  signInWithGoogle,
  signOut,
} from "@/lib/accountAuth";
import {
  listSessions,
  removeAccountSession,
  type SessionInfo,
} from "@/lib/accountSessions";
import { openOnlineSession } from "@/lib/openOnlineSession";
import { sessionMessage } from "@/lib/onlineSessions";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch } from "@/lib/redux/hooks";
import {
  button,
  primary,
  field,
  danger,
  accessLabel,
  SharingPanel,
} from "./SharingPanel";

export default function AccountButton() {
  const account = useSyncExternalStore(subscribeAccount, getAccount);
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);
  const label = account ? "My sessions" : "Sign in";
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-gray-700"
        onClick={() => {
          setVisible(true);
          dialog.current?.showModal();
        }}
        aria-haspopup="dialog"
      >
        <UserCircleIcon className="size-5" />
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-label={label}
        onClose={() => {
          if (!getAccount()) signOut();
          setVisible(false);
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className={
          "m-auto max-h-[85vh] max-w-[95vw] overflow-y-auto rounded-lg border border-gray-200 bg-white p-5 text-left text-sm text-gray-900 shadow-xl backdrop:bg-black/35 dark:border-gray-600 dark:bg-dark-surface dark:text-white " +
          (account ? "w-[42rem]" : "w-[25rem]")
        }
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{label}</h2>
          <button
            type="button"
            aria-label="Close"
            className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
            onClick={close}
          >
            <XMarkIcon className="size-5" />
          </button>
        </div>
        {visible &&
          (account ? (
            <MySessions key={account.sub} account={account} close={close} />
          ) : (
            <SignIn close={close} />
          ))}
      </dialog>
    </>
  );
}

type Close = { close: () => void };

function SignIn({ close }: Close) {
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState<EmailChallenge>();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Sign-in failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <p>
        Save private sessions and manage sharing across devices. You can also
        keep browsing as a guest.
      </p>
      {!challenge && siteConfig.accounts?.google && (
        <>
          <button
            type="button"
            className={button + " w-full"}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await signInWithGoogle();
                close();
              })
            }
          >
            Continue with Google
          </button>
          <div className="flex items-center gap-3 text-xs">
            <hr className="flex-1 border-gray-300" />
            or use email
            <hr className="flex-1 border-gray-300" />
          </div>
        </>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          void run(async () => {
            if (challenge) {
              await confirmEmailCode(challenge, code.trim());
              close();
            } else {
              setChallenge(await sendEmailCode(email.trim()));
            }
          });
        }}
      >
        {challenge ? (
          <>
            <p>
              Enter the code sent to{" "}
              <strong className="break-all">{email}</strong>.
            </p>
            <label className="block">
              Email code
              <input
                autoFocus
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                className={field + " mt-1 w-full"}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label className="block">
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              className={field + " mt-1 w-full"}
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        <button className={primary + " w-full"} disabled={busy}>
          {busy
            ? "Please wait…"
            : challenge
              ? "Verify code"
              : "Send sign-in code"}
        </button>
        {challenge && (
          <button
            type="button"
            disabled={busy}
            className="underline"
            onClick={() => {
              setChallenge(undefined);
              setCode("");
              setError("");
            }}
          >
            Change email or request a new code
          </button>
        )}
      </form>
      {error && (
        <p role="alert" className={danger}>
          {error}
        </p>
      )}
      <p className="text-xs text-gray-600 dark:text-gray-300">
        {siteConfig.accounts?.google &&
          "Use the same sign-in method each time. Google and email can create separate accounts. "}
        Reloading signs you out. Local copies stay in this browser.
      </p>
    </div>
  );
}

function MySessions({
  account,
  close,
}: Close & { account: { email: string; sub: string } }) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [items, setItems] = useState<SessionInfo[]>([]);
  const [expanded, setExpanded] = useState("");
  const [deleting, setDeleting] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    setBusy(true);
    setError("");
    setExpanded("");
    setDeleting("");
    listSessions()
      .then((rows) => {
        if (live) setItems(rows);
      })
      .catch((reason) => {
        if (live) setError(sessionMessage(reason));
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [refresh]);
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(sessionMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="mr-auto break-all font-medium">{account.email}</span>
        <button
          type="button"
          className="underline"
          disabled={busy}
          onClick={() => setRefresh((value) => value + 1)}
        >
          Refresh list
        </button>
        <button
          type="button"
          className={button}
          onClick={() => {
            close();
            signOut();
          }}
        >
          Sign out
        </button>
      </div>
      <p>
        Use <strong>Sessions</strong> in the browser to save your current view.
        Each owner save renews the session for 365 days.
      </p>
      {error && (
        <p role="alert" className={danger}>
          {error}
        </p>
      )}
      {busy && <p role="status">Working…</p>}
      {!busy && !error && !items.length && (
        <p className="rounded border border-dashed border-gray-300 p-4 text-center">
          No saved sessions yet.
        </p>
      )}
      {items.map((item) => (
        <section
          key={item.id}
          className="space-y-3 rounded border border-gray-200 p-3 dark:border-gray-600"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="break-words font-medium">
                {item.title || "Untitled session"}
              </h3>
              <p className="text-xs">
                {item.genomeId} · {accessLabel[item.access]} · Expires{" "}
                {new Date(item.expiresAt * 1000).toLocaleDateString()}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primary}
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await openOnlineSession(dispatch, store.getState, {
                      id: item.id,
                      owner: account.sub,
                    });
                    close();
                  })
                }
              >
                Open
              </button>
              <button
                type="button"
                className={button}
                disabled={busy}
                aria-expanded={expanded === item.id}
                onClick={() => {
                  setDeleting("");
                  setExpanded(expanded === item.id ? "" : item.id);
                }}
              >
                Sharing
              </button>
              <button
                type="button"
                className={button + " " + danger}
                disabled={busy}
                onClick={() => {
                  setDeleting(item.id);
                  setExpanded("");
                }}
              >
                Delete
              </button>
            </div>
          </div>
          {expanded === item.id && (
            <SharingPanel
              session={item}
              onChange={(next) =>
                setItems((rows) =>
                  rows.map((row) => (row.id === item.id ? next : row)),
                )
              }
            />
          )}
          {deleting === item.id && (
            <div className="space-y-2">
              <p>
                Delete this online session and disable its links? Local copies
                will remain.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className={button + " " + danger}
                  onClick={() =>
                    act(async () => {
                      await removeAccountSession(item);
                      setItems((rows) =>
                        rows.filter((row) => row.id !== item.id),
                      );
                      setDeleting("");
                    })
                  }
                >
                  Confirm delete
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={button}
                  onClick={() => setDeleting("")}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      ))}
      <p className="text-xs text-gray-600 dark:text-gray-300">
        Signing out leaves local copies and history here. On a shared computer,
        use a private window and close it when finished.
      </p>
    </div>
  );
}
