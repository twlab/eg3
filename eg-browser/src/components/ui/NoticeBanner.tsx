import {
  ExclamationTriangleIcon,
  InformationCircleIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { AnimatePresence, motion } from "framer-motion";

import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { dismissNotice, selectNotice } from "@/lib/redux/slices/utilitySlice";

/**
 * A dismissible message at the top of the page, for things the user should
 * know but that must not stop them: a link that could only be loaded in part,
 * a hub that could not be fetched. It replaces blocking `alert()` dialogs, so
 * the browser underneath is usable while the message is up. It stays until
 * dismissed, since it may explain why the view is not what a link promised.
 */
export default function NoticeBanner({
  top,
  onReviewSessions,
}: {
  onReviewSessions: () => void;
  /** Distance from the top of the viewport, so it clears the nav bar. */
  top: number;
}) {
  const dispatch = useAppDispatch();
  const notice = useAppSelector(selectNotice);
  const dismiss = () => {
    if (notice?.recoveryKey) {
      try { sessionStorage.removeItem(notice.recoveryKey); } catch { /* storage disabled */ }
    }
    dispatch(dismissNotice());
  };
  const isError = notice?.level === "error";

  return (
    // centered, so it does not sit on the storage banner in the right corner
    <div
      className="fixed inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
      style={{ top }}
    >
      <AnimatePresence>
        {notice ? (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}
            role={isError ? "alert" : "status"}
            className={`pointer-events-auto max-w-xl rounded-lg bg-white dark:bg-dark-secondary shadow-lg border p-2.5 ${
              isError ? "border-red-400/60" : "border-blue-400/60"
            }`}
          >
            <div className="flex items-start gap-2">
              {isError ? (
                <ExclamationTriangleIcon className="size-4 shrink-0 mt-0.5 text-red-500" />
              ) : (
                <InformationCircleIcon className="size-4 shrink-0 mt-0.5 text-blue-500" />
              )}
              <div className="min-w-0 flex-1 text-xs leading-snug text-primary dark:text-dark-primary">
                {notice.recoveryKey && <p className="font-semibold text-sm mb-0.5">Both views saved</p>}
                <p className="break-words">{notice.message}</p>
                {notice.recoveryKey && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button type="button" className="rounded bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800" onClick={dismiss}>
                      Keep both
                    </button>
                    <button type="button" className="rounded border border-gray-300 px-3 py-1.5 font-medium hover:bg-gray-100 dark:border-gray-600 dark:hover:bg-gray-700" onClick={() => {
                      dismiss();
                      onReviewSessions();
                    }}>
                      Review sessions
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={dismiss}
                className="shrink-0 p-0.5 rounded text-gray-500 hover:text-red-600 hover:bg-red-100 dark:hover:bg-red-700 transition-colors duration-150"
                title="Dismiss"
                aria-label="Dismiss message"
              >
                <XMarkIcon className="size-4" />
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
