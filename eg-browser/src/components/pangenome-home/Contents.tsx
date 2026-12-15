import { CheckIcon, LockIcon } from "./homeIcons";
import type { HomeStep } from "./homeLogic";

/* ══════════════════════════════════════════════════════════════════════════
   The contents panel: the page's four steps, each done, current or locked,
   with Open under them and "Start over" under Open. A glass panel of its
   own, 140 px wide, to the left of the big one and outside it. It stays in
   view as the page scrolls, so Open is always in reach. It is in the page only once a pangenome is chosen, and
   comes with the page's appear animation.

   A step's name goes to its section. Open is greyed, with what is missing
   said under it, until a pangenome, a reference and a haplotype are chosen.
   ══════════════════════════════════════════════════════════════════════════ */

export default function Contents({
  steps,
  canOpen,
  openNote,
  opening,
  onJump,
  onStartOver,
  onOpen,
}: {
  steps: HomeStep[];
  canOpen: boolean;
  openNote: string;
  /** The view is being opened. */
  opening: boolean;
  /** A step's name clicked: its section into view. */
  onJump: (n: number) => void;
  onStartOver: () => void;
  onOpen: () => void;
}) {
  return (
    <nav className="pgh-toc pgh-appear" aria-label="On this page">
      <div className="pgh-toc-head">
        <span className="pgh-eyebrow">On this page</span>
      </div>
      {steps.map((step, index) => {
        /* "optional" is the tracks' step with none added: a number on the
           waiting disc, not a lock. */
        const orb = step.state === "optional" ? "later" : step.state;
        return (
          <div className="pgh-toc-item" key={step.n}>
            <div className="pgh-toc-rail">
              <span className={`pgh-orb pgh-mini pgh-${orb}`}>
                {step.state === "done" ? (
                  <CheckIcon size={10} width={3.8} />
                ) : step.state === "locked" ? (
                  <LockIcon label="locked" />
                ) : (
                  step.n
                )}
              </span>
              {index < steps.length - 1 && (
                <div aria-hidden="true" className={`pgh-toc-line${step.state === "done" ? " pgh-done" : ""}`} />
              )}
            </div>
            <div className="pgh-toc-words">
              {step.state === "locked" ? (
                <span className="pgh-toc-locked pgh-tocoff">{step.label}</span>
              ) : (
                <button type="button" className="pgh-toc-link pgh-toclink" onClick={() => onJump(step.n)}>
                  {step.label}
                </button>
              )}
              <span className="pgh-toc-note pgh-tocnote">{step.note}</span>
            </div>
          </div>
        );
      })}
      <div className="pgh-toc-foot">
        <button
          type="button"
          className="pgh-go pgh-green pgh-open-view"
          disabled={!canOpen || opening}
          onClick={onOpen}
        >
          {opening ? "Opening…" : "Open"}
        </button>
        {!canOpen && <span className="pgh-open-note pgh-opennote">{openNote}</span>}
        <button type="button" className="pgh-linkbtn pgh-warm" onClick={onStartOver}>
          Start over
        </button>
      </div>
    </nav>
  );
}
