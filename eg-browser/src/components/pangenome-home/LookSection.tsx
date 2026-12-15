import { StepOrb } from "./homeIcons";
import { chipLabel, placeSize, withCommas } from "./homeLogic";
import type { ContigRange, Place } from "./homeLogic";
import RangeBar from "./RangeBar";
import { QUICK_LAYERS } from "../genome-picker/quickQuery";

/* ══════════════════════════════════════════════════════════════════════════
   Section 2, Where do you want to look.

   Empty, its marker a lock, and saying why, until a pangenome is open; the loading bar while
   it opens, or why it did not. Then its references to choose from, and with
   a reference the place: typed in its field, or set on the bar that runs
   from the chosen chromosome's start to its end.

   The quick query's line is at the section's foot - under the bar once
   there is one - from the moment a pangenome is open, and not in the page
   before: a test takes its arrival as "the pangenome is shown".
   ══════════════════════════════════════════════════════════════════════════ */

export default function LookSection({
  name,
  opening,
  problem,
  references,
  reference,
  onPickReference,
  contigs,
  contig,
  onPickContig,
  range,
  place,
  placeText,
  placeProblem,
  onTypePlace,
  onLeavePlace,
  onPlace,
  context,
  onContext,
  done,
  quick,
}: {
  /** The chosen pangenome's name; null when none is chosen. */
  name: string | null;
  opening: boolean;
  /** Why the pangenome did not open. */
  problem: string | null;
  /** The open pangenome's references; null while none is open. */
  references: string[] | null;
  reference: string | null;
  onPickReference: (reference: string) => void;
  /** The chosen reference's contigs, in the chips' order. */
  contigs: string[];
  contig: string | null;
  onPickContig: (contig: string) => void;
  /** The chosen contig's range: undefined while it is measured, null when
      it has none. */
  range: ContigRange | null | undefined;
  place: Place | null;
  /** What the place field shows. */
  placeText: string;
  /** What is wrong with the place, in words; null when nothing is. */
  placeProblem: string | null;
  onTypePlace: (text: string) => void;
  /** The field left: a good place is written out in full. */
  onLeavePlace: () => void;
  /** A place set on the bar. */
  onPlace: (place: Place) => void;
  context: number;
  onContext: (context: number) => void;
  /** A reference is chosen and its place has nothing wrong. */
  done: boolean;
  quick: {
    text: string;
    onChange: (text: string) => void;
    onRun: () => void;
    /** The quick query is opening its view. */
    pending: boolean;
    problems: string[];
  };
}) {
  const ready = references !== null;
  const size = place ? placeSize(place) : null;
  return (
    <section
      id="pgh-look"
      className={`pgh-sec ${name !== null || problem ? "pgh-acc-teal" : "pgh-acc-off"}`}
      aria-labelledby="pgh-h-look"
    >
      <div className="pgh-sec-head">
        <StepOrb n={2} state={done ? "done" : ready ? "now" : "locked"} />
        <h2 id="pgh-h-look" className="pgh-sec-title">
          Where do you want to look?
        </h2>
        {name === null && !problem && (
          <span className="pgh-muted pgh-lock">Choose a pangenome first</span>
        )}
      </div>
      {opening && (
        <div className="pgh-unfold">
          <div className="pgh-fold-in">
            <div className="pgh-opening">
              <span className="pgh-opening-name">Opening {name}</span>
              <div className="pgh-bar" role="progressbar" aria-label="Opening">
                <div className="pgh-bar-fill" />
              </div>
            </div>
          </div>
        </div>
      )}
      {!opening && problem && (
        <div className="pgh-unfold">
          <div className="pgh-fold-in">
            <div className="pgh-look">
              <p className="pgh-problem" role="alert">
                {problem}
              </p>
            </div>
          </div>
        </div>
      )}
      {ready && (
        <div className="pgh-unfold">
          <div className="pgh-fold-in">
            <div className="pgh-look">
              <div className="pgh-look-row">
                <div className="pgh-group" role="group" aria-labelledby="pgh-l-ref">
                  <span id="pgh-l-ref" className="pgh-lbl">
                    Reference
                  </span>
                  <span className="pgh-segs">
                    {references.map((one) => (
                      <button
                        key={one}
                        type="button"
                        className={`pgh-seg${one === reference ? " pgh-on" : ""}`}
                        onClick={() => onPickReference(one)}
                        aria-pressed={one === reference}
                      >
                        {one}
                      </button>
                    ))}
                  </span>
                </div>
                {reference && (
                  <div className="pgh-place pgh-appear">
                    <label htmlFor="pgh-place" className="pgh-lbl">
                      Place
                    </label>
                    <input
                      id="pgh-place"
                      className="pgh-field pgh-mono"
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={!!placeProblem}
                      aria-describedby={placeProblem ? "pgh-place-problem" : undefined}
                      value={placeText}
                      onChange={(event) => onTypePlace(event.target.value)}
                      onBlur={onLeavePlace}
                    />
                    {size && (
                      <span className="pgh-tag pgh-a" id="pgh-place-size">
                        {size.text}
                        {size.wide ? " · wide: the view may be slow" : ""}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {reference && placeProblem && (
                <p id="pgh-place-problem" className="pgh-hint pgh-warm" role="alert">
                  {placeProblem}
                </p>
              )}
              {reference && (
                <div className="pgh-unfold">
                  <div className="pgh-fold-in">
                    <div className="pgh-look-more">
                      <div className="pgh-chroms" role="group" aria-labelledby="pgh-l-chrom">
                        <span id="pgh-l-chrom" className="pgh-lbl">
                          Chromosome
                        </span>
                        {contigs.map((one) => (
                          <button
                            key={one}
                            type="button"
                            className={`pgh-tog${one === contig ? " pgh-on" : ""}`}
                            onClick={() => onPickContig(one)}
                            aria-pressed={one === contig}
                            aria-label={one}
                          >
                            {chipLabel(one)}
                          </button>
                        ))}
                      </div>
                      <RangeBar range={range} place={place} onPlace={onPlace} />
                      <div className="pgh-range-ends pgh-rlabels">
                        <span className="pgh-mono" id="pgh-range-from">
                          {range ? withCommas(range.start) : "…"}
                        </span>
                        <span className="pgh-range-name pgh-rname">
                          {contig} in {reference}
                          {range === null ? ": its range could not be read" : ""}
                        </span>
                        <span className="pgh-mono" id="pgh-range-to">
                          {range ? withCommas(range.end) : "…"}
                        </span>
                      </div>
                      <details className="pgh-more-box">
                        <summary className="pgh-more">More options</summary>
                        <div className="pgh-more-row">
                          <label htmlFor="pgh-ctx" className="pgh-lbl">
                            Context
                          </label>
                          <input
                            id="pgh-ctx"
                            className="pgh-field pgh-mono"
                            inputMode="numeric"
                            value={String(context)}
                            /* Whole bases, zero or more: anything else typed is
                               left out. */
                            onChange={(event) => onContext(Number(event.target.value.replace(/\D/g, "").slice(0, 9)))}
                          />
                          <span className="pgh-more-note pgh-muted">
                            bp around the place, for what other haplotypes branch out to
                          </span>
                        </div>
                      </details>
                    </div>
                  </div>
                </div>
              )}
              <form
                className="pgh-quick"
                onSubmit={(event) => {
                  event.preventDefault();
                  quick.onRun();
                }}
              >
                <div className="pgh-quick-row">
                  <label htmlFor="pgv-quick" className="pgh-lbl">
                    Quick query
                  </label>
                  <input
                    id="pgv-quick"
                    className="pgh-field pgh-mono"
                    spellCheck={false}
                    autoComplete="off"
                    title={`The region, then haplotypes and tracks, split by |. A haplotype as HG005#1, a sample for all of its haplotypes, or all. Tracks: ${QUICK_LAYERS.join(", ")}.`}
                    placeholder="CHM13#0#chr14:99,954,999-99,985,000 | HG005#1 HG005#2 | methylation expression"
                    value={quick.text}
                    onChange={(event) => quick.onChange(event.target.value)}
                  />
                  <button type="submit" className="pgh-btn" disabled={!quick.text.trim() || quick.pending}>
                    {quick.pending ? "Opening…" : "Go"}
                  </button>
                </div>
                {quick.problems.map((text) => (
                  <p key={text} className="pgh-hint pgh-warm" role="alert">
                    {text}
                  </p>
                ))}
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
