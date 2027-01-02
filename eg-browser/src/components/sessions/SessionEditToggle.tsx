import { CheckIcon } from "@heroicons/react/24/outline";

import { selectVisibleSessions } from "@/lib/redux/sessionDeletion";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSessionId } from "@/lib/redux/slices/browserSlice";
import {
  selectSessionEditMode,
  setSessionEditMode,
} from "@/lib/redux/slices/navigationSlice";

/**
 * The Edit button that turns the session list's multi-select on and off: Edit
 * enters selection mode and Done leaves it.
 *
 * Self-contained on purpose: it reads everything it needs from the store, so it
 * can be handed to the panel chrome as an action without the panel knowing
 * anything about sessions.
 *
 * Renders nothing only when there is nothing to select: an empty list, or a
 * list holding just the session you are already in, which can't be deleted.
 * It shows on either tab — turning it on switches to the session list, which is
 * where the selecting happens.
 */
export default function SessionEditToggle() {
  const dispatch = useAppDispatch();
  const editMode = useAppSelector(selectSessionEditMode);
  const sessions = useAppSelector(selectVisibleSessions);
  const currentSessionId = useAppSelector(selectCurrentSessionId);

  const hasDeletableSession = sessions.some(
    (session) => session.id !== currentSessionId,
  );
  if (!editMode && !hasDeletableSession) return null;

  const label = editMode ? "Done selecting sessions" : "Select sessions";

  return (
    <button
      type="button"
      onClick={() => dispatch(setSessionEditMode(!editMode))}
      title={label}
      aria-label={label}
      aria-pressed={editMode}
      className="eg-session-edit"
    >
      {editMode && <CheckIcon width={14} aria-hidden="true" />}
      {editMode ? "Done" : "Edit"}
    </button>
  );
}
