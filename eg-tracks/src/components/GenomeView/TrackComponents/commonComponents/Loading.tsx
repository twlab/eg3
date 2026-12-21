import React, { useState, useRef, useEffect } from "react";
import "./loading.css";

interface PopoverProps {
  buttonLabel: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  height: number;
  xOffset?: number;
  color: string;
  legendWidth: number;
}

const Loading: React.FC<PopoverProps> = ({
  buttonLabel,
  children,
  className,
  height,
  xOffset = 0,
  legendWidth,
}) => {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close popover when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  return (
    <div
      ref={popoverRef}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
        }
      }}
      className={`popover-root ${className || ""}`}
      style={{
        position: "absolute",
        top: Math.max(0, height - 16),
        left: xOffset,
        pointerEvents: "auto",
      }}
    >
      <button
        type="button"
        className="popover-btn"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        style={{ width: legendWidth }}
      >
        <span className="loader" aria-hidden="true" />
        <span className="eg-loading-label">{buttonLabel}</span>
        <span className="popover-arrow" aria-hidden="true" />
      </button>
      {open && <div className="popover-panel">{children}</div>}
    </div>
  );
};

export default Loading;
