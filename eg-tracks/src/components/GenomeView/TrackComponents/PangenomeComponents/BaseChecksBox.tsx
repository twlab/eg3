import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { defaultBaseChecks, setBaseChecks, useBaseChecks, withCopiesOn, withFilterNumber, withInversion, withLimit, withLongest, withSameBase } from "./Visualization/baseChecks";
import { LIMITS, UNIT_ROWS } from "./Visualization/copyStretch";
import type { CopySettings, FilterRow } from "./Visualization/copyStretch";

/* ══════════════════════════════════════════════════════════════════════════
   The "Base checks" tool in the pangenome toolbar (PLAN-copies-stretch.md
   in eg3/claude-memory; the user, 2026-12-07: "We are going to have another
   tool, clicking it opens a box and ... the user can enable/disable
   checks"; "this tool would only be for pangenome").

   Finding and drawing a variant read the graph alone. A base check reads
   bases on top of that; each has a switch here. Two sections. "Check
   bubble base by base" (Visualization/baseNames.ts; the user: "in a
   section call check bubble base by base the user can enable/disable
   checks. For inversion that section would just have a <<<. Another
   options for check same base delin"): HGVS's two rules for a same-length
   change, on as the view starts, since HGVS is the default. And the
   copies stretch (Visualization/copyStretch.ts): its
   switch, the limit a stretch is found by - two named ones and the user's
   own ("implement both and let the user pick ... let the user change the
   filter too") - and the limit's table of numbers. Changing a number of a
   named limit makes the limit the user's own.

   The box is placed under its button on the page itself, so the toolbar's
   wrapping and clipping do not cut it. A press outside it, or Escape,
   closes it.
   ══════════════════════════════════════════════════════════════════════════ */

const LIMIT_CHOICES: Array<[CopySettings["limit"], string]> = [
  ["trexplorer", LIMITS.trexplorer.name],
  ["giab", LIMITS.giab.name],
  ["custom", "Custom"],
];

const BOX_WIDTH = 348;

/** A table's number as typed: a whole number of one or more, or none. */
const typed = (text: string): number | null => {
  const value = Math.floor(Number(text));
  return text.trim() !== "" && Number.isFinite(value) && value >= 1 ? value : null;
};

export default function BaseChecksBox({ fontSize }: { fontSize: number }) {
  const checks = useBaseChecks();
  const copies = checks.copies;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  /* Under the button, kept inside the window. */
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const at = button.current.getBoundingClientRect();
    setPlace({ left: Math.max(8, Math.min(at.left, window.innerWidth - BOX_WIDTH - 8)), top: at.bottom + 4 });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || button.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const size = Math.max(12, fontSize - 1);
  const named = copies.limit === "custom" ? null : LIMITS[copies.limit];
  const setNumber = (row: number, field: keyof FilterRow, text: string) => setBaseChecks(withFilterNumber(checks, row, field, typed(text)));
  const cell = (row: number, field: keyof FilterRow) => (
    <input
      type="number"
      min={1}
      step={1}
      inputMode="numeric"
      className="pgv-base-checks-number"
      aria-label={`Unit of ${UNIT_ROWS[row]}: least ${field}`}
      data-row={row}
      data-field={field}
      disabled={!copies.on}
      value={copies.filter.rows[row][field] ?? ""}
      placeholder="–"
      onChange={(event) => setNumber(row, field, event.target.value)}
      style={{ width: 64, padding: "1px 4px", border: "1px solid #d1d5db", borderRadius: 2, backgroundColor: "var(--bg-color, #ffffff)", color: "var(--font-color)", fontVariantNumeric: "tabular-nums" }}
    />
  );

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="pgv-base-checks-button rounded-xs px-2 py-0.5 cursor-pointer transition-colors"
        title="Base checks: what the view works out by reading bases, on top of the graph. Click to choose."
        onClick={() => setOpen(!open)}
        style={{
          fontSize: `${size}px`,
          border: open ? "1px solid #1d4ed8" : "1px solid #d1d5db",
          backgroundColor: open ? "#eff6ff" : "transparent",
          color: open ? "#1d4ed8" : "var(--font-color)",
        }}
      >
        Base checks
      </button>
      {open && place && (
        <div
          ref={box}
          role="dialog"
          aria-label="Base checks"
          className="pgv-base-checks-box"
          style={{
            position: "fixed",
            left: place.left,
            top: place.top,
            width: BOX_WIDTH,
            zIndex: 1000,
            padding: "10px 12px",
            border: "1px solid #d1d5db",
            borderRadius: 4,
            backgroundColor: "var(--bg-color, #ffffff)",
            color: "var(--font-color)",
            boxShadow: "0 6px 20px rgba(15, 23, 42, 0.18)",
            fontSize: `${size}px`,
            lineHeight: 1.4,
            whiteSpace: "normal",
          }}
        >
          <div style={{ fontWeight: 600 }}>Base checks</div>
          <div style={{ opacity: 0.75, marginBottom: 8 }}>The graph alone finds and draws a variant. These checks read bases on top of it.</div>

          <section className="pgv-base-checks-bubble" style={{ borderTop: "1px solid #e5e7eb", paddingTop: 8, marginBottom: 10 }}>
            <div style={{ fontWeight: 600 }}>Check bubble base by base</div>
            <div style={{ opacity: 0.75, margin: "2px 0 6px" }}>For a change of the same length on both sides. Names by HGVS 21.1.5.</div>
            <label className="flex items-center gap-2" style={{ cursor: "pointer" }}>
              <input type="checkbox" role="switch" className="pgv-check-inversion" checked={checks.inversion} onChange={(event) => setBaseChecks(withInversion(checks, event.target.checked))} />
              <span style={{ fontWeight: 600 }}>Inversion</span>
              <span aria-hidden="true" style={{ fontFamily: "monospace", letterSpacing: "-1px" }}>
                &lt;&lt;&lt;
              </span>
            </label>
            <div style={{ opacity: 0.75, margin: "2px 0 6px 22px" }}>
              Two or more changed bases that are the reference's bases read on the other strand (CA read TG) are drawn as an inversion. Off: a delins.
            </div>
            <label className="flex items-center gap-2" style={{ cursor: "pointer" }}>
              <input type="checkbox" role="switch" className="pgv-check-same-base" checked={checks.sameBase} onChange={(event) => setBaseChecks(withSameBase(checks, event.target.checked))} />
              <span style={{ fontWeight: 600 }}>Same base inside a delins</span>
            </label>
            <div style={{ opacity: 0.75, margin: "2px 0 6px 22px" }}>
              An unchanged base inside splits the change: each run of changed bases is its own variant. Off: the whole is one delins.
            </div>
            <div className="pgv-base-checks-own-rule" style={{ opacity: 0.75 }}>
              Changes that touch stay apart, as the graph's edges cut them. This is the browser's own rule: HGVS writes them as one delins.
            </div>
          </section>

          <section className="pgv-base-checks-copies" style={{ borderTop: "1px solid #e5e7eb", paddingTop: 8 }}>
            <label className="flex items-center gap-2" style={{ fontWeight: 600, cursor: "pointer" }}>
              <input type="checkbox" role="switch" className="pgv-copies-switch" checked={copies.on} onChange={(event) => setBaseChecks(withCopiesOn(checks, event.target.checked))} />
              <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: "#0891B2" }} />
              Copies stretch
            </label>
            <div style={{ opacity: 0.75, margin: "2px 0 8px" }}>
              A run of the reference that repeats one unit (T, or TAAA). It is marked only where a haplotype on screen differs inside it.
            </div>

            <div role="radiogroup" aria-label="Limit" className="flex items-center gap-1" style={{ marginBottom: 4 }}>
              <span style={{ marginRight: 4 }}>Limit</span>
              {LIMIT_CHOICES.map(([value, label]) => {
                const on = copies.limit === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-limit={value}
                    disabled={!copies.on}
                    className="pgv-copies-limit rounded-xs px-2 py-0.5 cursor-pointer"
                    onClick={() => setBaseChecks(withLimit(checks, value))}
                    style={{
                      border: on ? "1px solid #1d4ed8" : "1px solid #d1d5db",
                      backgroundColor: on ? "#eff6ff" : "transparent",
                      color: on ? "#1d4ed8" : "var(--font-color)",
                      opacity: copies.on ? 1 : 0.5,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="pgv-copies-source" style={{ opacity: 0.75, marginBottom: 8 }}>
              {named ? (
                <>
                  {named.words}. <span style={{ fontStyle: "italic" }}>{named.source}</span>
                </>
              ) : (
                "Your own numbers. A run must reach both numbers of its row; a row with none is not looked for."
              )}
            </div>

            <table className="pgv-copies-table" style={{ borderCollapse: "collapse", opacity: copies.on ? 1 : 0.5 }}>
              <thead>
                <tr style={{ textAlign: "left" }}>
                  <th style={{ fontWeight: 500, paddingRight: 12 }}>Unit, bases</th>
                  <th style={{ fontWeight: 500, paddingRight: 8 }}>Least bases</th>
                  <th style={{ fontWeight: 500 }}>Least copies</th>
                </tr>
              </thead>
              <tbody>
                {UNIT_ROWS.map((name, row) => (
                  <tr key={name}>
                    <td style={{ paddingRight: 12 }}>{name}</td>
                    <td style={{ paddingRight: 8, paddingTop: 2 }}>{cell(row, "bases")}</td>
                    <td style={{ paddingTop: 2 }}>{cell(row, "copies")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="flex items-center gap-2" style={{ marginTop: 6, opacity: copies.on ? 1 : 0.5 }}>
              Longest unit looked for
              <input
                type="number"
                min={1}
                step={1}
                className="pgv-copies-longest"
                disabled={!copies.on}
                value={copies.filter.longest}
                onChange={(event) => {
                  const value = typed(event.target.value);
                  if (value !== null) setBaseChecks(withLongest(checks, value));
                }}
                style={{ width: 72, padding: "1px 4px", border: "1px solid #d1d5db", borderRadius: 2, backgroundColor: "var(--bg-color, #ffffff)", color: "var(--font-color)", fontVariantNumeric: "tabular-nums" }}
              />
              bases
            </label>
            <div style={{ opacity: 0.75, marginTop: 6 }}>Two whole copies at the least, whatever the numbers say.</div>
          </section>

          <div className="flex items-center" style={{ justifyContent: "space-between", marginTop: 10 }}>
            <button
              type="button"
              className="pgv-base-checks-reset rounded-xs px-2 py-0.5 cursor-pointer"
              onClick={() => setBaseChecks(defaultBaseChecks())}
              style={{ border: "1px solid #d1d5db", backgroundColor: "transparent", color: "var(--font-color)" }}
            >
              Reset
            </button>
            <button
              type="button"
              className="pgv-base-checks-close rounded-xs px-2 py-0.5 cursor-pointer"
              onClick={() => setOpen(false)}
              style={{ border: "1px solid #d1d5db", backgroundColor: "transparent", color: "var(--font-color)" }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
