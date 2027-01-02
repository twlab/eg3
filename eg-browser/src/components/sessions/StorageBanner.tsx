import { ExclamationTriangleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  dismissStorageNearlyFull,
  selectStorageFull,
  selectStorageNearlyFull,
} from "@/lib/redux/slices/utilitySlice";
import SessionBackupButton from "./SessionBackupButton";

export default function StorageBanner({ top }: { top: number }) {
  const dispatch = useAppDispatch();
  const full = useAppSelector(selectStorageFull);
  const nearlyFull = useAppSelector(selectStorageNearlyFull);
  if (!full && !nearlyFull) return null;

  // The early warning can be dismissed. A failed save stays visible until
  // a successful write, including if the user switches to another session.
  return (
    <div className="fixed right-3 z-50 w-64 rounded-lg bg-white dark:bg-dark-secondary shadow-lg border border-amber-400/60 p-2.5"
      style={{ top }}>
      <div className="flex items-start gap-2">
        <ExclamationTriangleIcon aria-hidden="true"
          className={"size-4 shrink-0 mt-0.5 " + (full ? "text-red-500" : "text-amber-500")} />
        <div className="flex flex-col items-start gap-1">
          <p role={full ? "alert" : "status"} className="text-xs leading-snug text-primary dark:text-dark-primary">
            <strong>{full ? "Session storage is full." : "Session storage is nearly full."}</strong>{" "}
            {full ? "Recent edits may be unsaved. Back up your work before leaving this page."
              : "Review local sessions and back up any you want to keep."}
          </p>
          <SessionBackupButton storage />
        </div>
        {!full && (
          <button type="button" onClick={() => dispatch(dismissStorageNearlyFull())}
            className="shrink-0 p-0.5 rounded text-gray-500 hover:text-red-600 hover:bg-red-100"
            title="Dismiss" aria-label="Dismiss storage warning">
            <XMarkIcon className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
