import { XMarkIcon } from "@heroicons/react/24/outline";

export default function ClosePanelButton({
  onClick,
  title = "Close panel",
}: {
  onClick?: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={title}
      title={title}
      className="eg-panel-icon"
    >
      <XMarkIcon width={18} aria-hidden="true" />
    </button>
  );
}
