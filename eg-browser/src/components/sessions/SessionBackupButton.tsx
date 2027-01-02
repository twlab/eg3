import { lazy, Suspense, useState } from "react";
import { ArchiveBoxArrowDownIcon } from "@heroicons/react/16/solid";

const SessionBackup = lazy(() => import("./SessionBackup"));

export default function SessionBackupButton({
  restore = false, selectedIds,
}: { restore?: boolean; selectedIds?: string[] }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" className="eg-panel-link inline-flex shrink-0 items-center gap-1 text-[13px]"
        aria-haspopup="dialog" aria-label={restore ? "Restore ZIP" : "Backup & restore"}
        onClick={() => setOpen(true)}>
        <ArchiveBoxArrowDownIcon width={16} aria-hidden="true" />
        {restore ? "Restore ZIP" : <span>Backup<span className="eg-backup-long"> &amp; restore</span></span>}
      </button>
      {open && (
        <Suspense fallback={<span role="status">Opening…</span>}>
          <SessionBackup restore={restore} selectedIds={selectedIds} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
