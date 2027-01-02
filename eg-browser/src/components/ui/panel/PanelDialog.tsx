import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import "./PanelDialog.css";

interface Props {
  title: string;
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  closeLabel?: string;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  className?: string;
  width?: string;
  children: ReactNode;
}

export default function PanelDialog({
  title, subtitle, headerActions, closeLabel = "Close", onClose, closeOnBackdrop = true,
  className = "", width = "32rem", children,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const backdrop = useRef(false);

  // Close before React removes the dialog so the browser restores focus to
  // the opener. Keep the native top layer even inside a docked, clipped panel.
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={"eg-panel-dialog " + className}
      style={{ width }}
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => {
        // React bubbles cancel to parent dialogs. Escape in Session backup
        // should return focus to My sessions and leave that dialog open.
        event.stopPropagation();
        event.preventDefault();
        onClose();
      }}
      onPointerDown={event => {
        backdrop.current = event.target === event.currentTarget;
      }}
      onClick={event => {
        if (closeOnBackdrop && backdrop.current && event.target === event.currentTarget) onClose();
      }}
    >
      <header className="eg-panel-bar">
        <div className="min-w-0 mr-auto">
          <h2 className="eg-panel-heading" id={titleId}>{title}</h2>
          {subtitle && <div className="eg-panel-note text-xs">{subtitle}</div>}
        </div>
        <div className="eg-panel-actions">
          {headerActions}
          <button type="button" className="eg-panel-icon" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <XMarkIcon width={18} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="eg-panel-content">{children}</div>
    </dialog>
  );
}
