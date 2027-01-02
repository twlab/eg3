import { ArrowUturnLeftIcon } from "@heroicons/react/16/solid";
import { useIsPresent } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  commitSessionDeletion, selectDeletingSessions, selectPendingDeletion, undoSessionDeletion, undoSeconds,
} from "@/lib/redux/sessionDeletion";

function Countdown({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span aria-hidden="true">in {Math.max(0, Math.ceil((expiresAt - now) / 1000))}s</span>;
}

export default function SessionDeletionNotice({ floating = false }: { floating?: boolean }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector(selectPendingDeletion);
  const rows = useAppSelector(selectDeletingSessions);
  const present = useIsPresent();
  const undoButton = useRef<HTMLButtonElement>(null);
  const previous = useRef(pending);
  useEffect(() => {
    // Confirming disables the Delete button. Keep keyboard focus on the
    // safe choice without stealing it when the panel closes or reopens.
    if (pending && previous.current?.expiresAt !== pending.expiresAt && !floating) undoButton.current?.focus();
    previous.current = pending;
  }, [pending, floating]);
  if (!pending || !rows.length || !present) return null;

  const first = rows[0];
  const label = rows.length > 1 ? rows.length + " sessions"
    : first.title ? "“" + first.title + "”" : first.genomeId + " session";

  return (
    <div className={"eg-delete-notice" + (floating ? " is-floating" : "")}>
      <span role="status">
        Deleting <span className="truncate mx-1" title={label}>{label}</span>
        <span className="sr-only"> from this device in {undoSeconds} seconds.</span>
        <Countdown key={pending.expiresAt} expiresAt={pending.expiresAt} />
      </span>
      <button ref={undoButton} type="button" className="eg-undo-delete" aria-label="Undo deletion"
        onClick={() => dispatch(undoSessionDeletion())}>
        <ArrowUturnLeftIcon width={15} aria-hidden="true" />
        Undo
      </button>
      <button type="button" onClick={() => dispatch(commitSessionDeletion())}>Delete now</button>
    </div>
  );
}
