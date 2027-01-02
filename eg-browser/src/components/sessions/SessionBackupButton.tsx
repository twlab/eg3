import { lazy, Suspense, useState } from "react";
import { ArchiveBoxArrowDownIcon, CircleStackIcon } from "@heroicons/react/16/solid";

const SessionBackup = lazy(() => import("./SessionBackup"));

export default function SessionBackupButton({
  restore = false, storage = false, selectedIds,
}: { restore?: boolean; storage?: boolean; selectedIds?: string[] }) {
  const [open, setOpen] = useState(false);

  const label = storage ? "Manage storage" : restore ? "Restore ZIP" : "Backup & restore";
  const Icon = storage ? CircleStackIcon : ArchiveBoxArrowDownIcon;
  return (
    <>
      <button type="button" className="eg-panel-link inline-flex shrink-0 items-center gap-1 text-[13px]"
        aria-haspopup="dialog" aria-label={label}
        onClick={() => setOpen(true)}>
        <Icon width={16} aria-hidden="true" />
        {storage ? "Storage" : restore ? label : <span>Backup<span className="eg-backup-long"> &amp; restore</span></span>}
      </button>
      {open && (
        <Suspense fallback={<span role="status">Opening…</span>}>
          <SessionBackup storage={storage} restore={restore} selectedIds={selectedIds} close={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
