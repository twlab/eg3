import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAccount, restoreSignIn, signOut, subscribeAccount } from "@/lib/accountAuth";
import { call, type Member, type SharedState } from "@/lib/collaboration";
import { LiveError, type ViewerKey } from "@/lib/liveApi";
import { SignIn } from "../AccountDialog";

let restored: Promise<void> | undefined;
type Join = (sub: string, state: SharedState) => void;

export default function RequestAccess({ viewer, join }: { viewer: ViewerKey; join: Join }) {
  const [open, setOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [name, setName] = useState("");
  const [pending, setPending] = useState<{ sub: string; member: Member } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const account = useSyncExternalStore(subscribeAccount, getAccount);
  const dialog = useRef<HTMLDialogElement>(null);
  const joinRef = useRef(join);
  joinRef.current = join;
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  // Ordinary viewers never contact the account service. Restore a sign-in
  // only when the user has chosen to request access.
  async function show() {
    setError("");
    setOpen(true);
    if (account) return;
    setRestoring(true);
    try { await (restored ??= restoreSignIn()); } catch { /* sign in below */ }
    finally { setRestoring(false); }
  }
  useEffect(() => {
    if (!pending) return;
    if (pending.sub !== account?.sub) {
      setPending(null);
      return;
    }
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(sub: string) {
      try {
        const state = await call({ id: viewer.id, sub }, { action: "status" });
        if (stop) return;
        if (state.role === "editor") {
          setPending(null);
          setOpen(false);
          joinRef.current(sub, state);
          return;
        }
        setError("");
      } catch (e) {
        if (stop) return;
        if (e instanceof LiveError && [401, 403, 404].includes(e.status)) {
          setPending(null);
          setError("The request is no longer active. You can still follow.");
          return;
        }
        setError("Reconnecting…");
      }
      timer = setTimeout(() => void poll(sub), 3000);
    }
    timer = setTimeout(() => void poll(pending.sub), 2000);
    return () => { stop = true; clearTimeout(timer); };
  }, [pending, account?.sub, viewer.id]);

  async function send() {
    if (!account || busy) return;
    setBusy(true);
    setError("");
    try {
      const { sub } = account;
      const result = await call({ id: viewer.id, sub }, pending ? { action: "leave" } :
        { action: "request", viewerToken: viewer.viewerToken, name: name.trim() });
      if (result.role === "host") {
        setError("You’re hosting this collaboration. Manage it in your original tab.");
      } else if (result.role === "pending") {
        setPending({ member: result.self, sub });
      } else {
        setPending(null);
        setOpen(false);
        if (result.role === "editor") joinRef.current(sub, result);
      }
    } catch (e) {
      setError(e instanceof LiveError && e.status === 400 ? "Use a display name without an email or URL."
        : e instanceof LiveError && e.status === 429 ? "The room is busy or full. Please try again later."
        : "Could not update your request. Check your connection and try again.");
    } finally { setBusy(false); }
  }

  return <>
    <button className="co-btn" onClick={show}>{pending ? "Request pending" : "Request to edit"}</button>
    <dialog ref={dialog} className="co-dialog" onCancel={() => setOpen(false)}>
      <div className="co-section">
        <strong>{account ? "Request to edit" : "Sign in to edit"}</strong>
        <button className="co-btn" onClick={() => setOpen(false)}>Close</button>
      </div>
      {restoring ? <p>Checking sign-in…</p> : !account ? <SignIn collaboration close={() => {}} /> :
        <form className="co-form" onSubmit={e => { e.preventDefault(); void send(); }}>
          {pending ? <>
            <p>Waiting for host approval. Confirm this request code with the host directly.</p>
            <strong className="font-mono text-lg tracking-widest">{pending.member.id}</strong>
            <button className="co-btn" disabled={busy}>Cancel request</button>
          </> : <>
            <p>The host sees your display name and a request code. Your email stays private.</p>
            <label>Display name<input autoFocus required maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
            <div><button disabled={busy || !name.trim()} className="co-btn primary">Send request</button>
              <button type="button" className="co-btn" onClick={() => signOut()}>Sign out</button></div>
          </>}
        </form>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </>;
}
