/* The home page's small drawings, as the mockup has them. Each takes the
   colour of the text round it. */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export const CheckIcon = ({ size = 12, width = 3.6 }: { size?: number; width?: number }) => (
  <svg aria-label="done" width={size} height={size} viewBox="0 0 24 24" {...stroke} strokeWidth={width}>
    <path d="M5 12l5 5 9-10" />
  </svg>
);

export const LockIcon = ({ size = 10, width = 2.8, label }: { size?: number; width?: number; label?: string }) => (
  <svg aria-label={label} aria-hidden={label ? undefined : true} width={size} height={size} viewBox="0 0 24 24" {...stroke} strokeWidth={width}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

export const ChevronIcon = () => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" {...stroke} strokeWidth={3}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);

export const InfoIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" {...stroke} strokeWidth={2.2}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

export const UploadIcon = ({ size = 14 }: { size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" {...stroke} strokeWidth={2.2}>
    <path d="M12 15V4M7 9l5-5 5 5" />
    <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
  </svg>
);

export const LinkIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" {...stroke} strokeWidth={2.2}>
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
    <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  </svg>
);

/** A section's step marker: its number; a check once the step is done; a
    lock on a plain white disc while the section cannot be opened yet. */
export const StepOrb = ({ n, state }: { n: number; state: "done" | "now" | "later" | "locked" }) => (
  <span className={`pgh-orb pgh-${state}`}>
    {state === "done" ? <CheckIcon /> : state === "locked" ? <LockIcon size={12} width={2.6} label="locked" /> : n}
  </span>
);

/** The light ribbons across the glass panel. */
export const Swoosh = () => (
  <div className="pgh-swoosh" aria-hidden="true">
    <svg viewBox="0 0 1200 800" preserveAspectRatio="none">
      <defs>
        <linearGradient id="pgh-sw1" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".45" stopColor="#fff" stopOpacity=".34" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="pgh-sw2" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#eaffd2" stopOpacity="0" />
          <stop offset=".6" stopColor="#eaffd2" stopOpacity=".38" />
          <stop offset="1" stopColor="#eaffd2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 560 C 260 470, 520 640, 800 520 S 1100 430, 1200 470 L 1200 520 C 1080 490, 960 560, 800 600 C 520 680, 250 540, 0 610 Z" fill="url(#pgh-sw1)" />
      <path d="M0 650 C 300 570, 600 730, 900 620 S 1150 570, 1200 600 L 1200 626 C 1120 610, 1010 650, 900 670 C 600 750, 300 620, 0 690 Z" fill="url(#pgh-sw2)" />
      <path d="M0 170 C 240 110, 480 220, 760 140 S 1080 80, 1200 110 L 1200 132 C 1060 112, 900 182, 760 192 C 480 252, 230 152, 0 206 Z" fill="url(#pgh-sw1)" opacity=".7" />
    </svg>
  </div>
);
