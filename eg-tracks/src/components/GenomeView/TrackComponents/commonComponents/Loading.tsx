import { useState, useRef, useEffect } from "react";
import "./loading.css";

interface LoadingProps {
  label: string;
  legendWidth: number;
  requests?: { genomicLoci?: { toString(): string }[] }[];
}

export default function Loading({ label, legendWidth, requests }: LoadingProps) {
  const hasRegions = requests?.some(request => request.genomicLoci?.length);
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(event: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  const status = "Loading " + label;
  const spinner = <span className="eg-track-spinner" aria-hidden="true" />;
  return (
    <div
      className="eg-track-loading"
      ref={popoverRef}
      style={{ left: legendWidth }}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      {hasRegions ? (
        <button
          type="button"
          title="Show regions being loaded"
          aria-label={status + ". Show regions"}
          aria-expanded={open}
          onClick={() => setOpen(prev => !prev)}
        >
          {spinner}
        </button>
      ) : (
        <span role="status" aria-label={status}>{spinner}</span>
      )}
      {open && hasRegions && (
        <div className="popover-panel">
          {requests?.map((request, index) => (
            <div key={index}>{request.genomicLoci?.join(", ")}</div>
          ))}
        </div>
      )}
    </div>
  );
}
