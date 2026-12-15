import { useRef, useState } from "react";

import { hprcReferenceOf } from "../../core/hprc/hprcCatalog";
import type { HprcTrack } from "../../core/hprc/hprcCatalog";
import HangCard from "./HangCard";
import { CheckIcon, StepOrb } from "./homeIcons";
import { cellKey, cellState, cellTracks, colourOf, HOME_KINDS, kindColumn, toggleCell } from "./homeLogic";

/* ══════════════════════════════════════════════════════════════════════════
   Section 4, Add tracks for haplotypes: the HPRC's epigenome data, as a
   grid. A column a kind of data, a row a picked haplotype, a cell to add
   that kind under that haplotype's row - where the HPRC's track list has it
   in the haplotype's own coordinates, and "No data" where it has not. On a
   graph whose reference the list does not know, every cell is "No data".

   A cell stands for the kind's tracks the HPRC's site starts on: adding
   methylation adds the haplotype's methylation tracks and its CpG islands.

   "Change order" hangs the rows as they will stack under the reference: a
   row is dragged, or moved with its arrows. The order is the view's.
   ══════════════════════════════════════════════════════════════════════════ */

/* How each kind is drawn small: its swatch in the grid's head, its strip
   under a row in the order card. The mockup's. */
const LOOK: Record<string, string> = {
  methylation: "repeating-linear-gradient(90deg, #6b4fb3 0 2px, transparent 2px 9px), #efeaf9",
  expression: "radial-gradient(40px 9px at 40% 100%, #2a9d8f 0, #2a9d8f 60%, transparent 62%), #e6f5f3",
  chromatin_accessibility: "repeating-linear-gradient(90deg, #c2410c 0 6px, transparent 6px 14px), #fdeee6",
  chromatin_conformation: "radial-gradient(30px 12px at 30% 100%, transparent 56%, #7c3aed 58%, transparent 64%), #f1eafd",
};

/** A kind's name inside a line of words: its capital dropped, unless the
    word is all capitals (DNA). */
const inSentence = (name: string) =>
  /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;

const Grip = () => (
  <svg className="pgh-grip" aria-hidden="true" width="12" height="16" viewBox="0 0 12 16" fill="#7f8f9c">
    <circle cx="3" cy="3" r="1.5" />
    <circle cx="9" cy="3" r="1.5" />
    <circle cx="3" cy="8" r="1.5" />
    <circle cx="9" cy="8" r="1.5" />
    <circle cx="3" cy="13" r="1.5" />
    <circle cx="9" cy="13" r="1.5" />
  </svg>
);

export default function TrackSection({
  reference,
  haps,
  colours,
  cells,
  catalog,
  problem,
  onCells,
  onMove,
}: {
  reference: string;
  /** The picked haplotypes, in row order. */
  haps: string[];
  colours: Record<string, number>;
  /** The cells added, as `haplotype|kind`. */
  cells: string[];
  /** The HPRC's track list; null while it is not in. */
  catalog: HprcTrack[] | null;
  /** Why the list did not load. */
  problem: string | null;
  onCells: (cells: string[]) => void;
  /** A row moved from one place in the order to another. */
  onMove: (from: number, to: number) => void;
}) {
  const [ordering, setOrdering] = useState(false);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const orderButton = useRef<HTMLButtonElement>(null);
  /* A list that did not load has no data to offer: the cells say so. */
  const list = catalog ?? (problem ? [] : null);
  const loading = list === null && hprcReferenceOf(reference) !== null;
  const closeOrder = () => {
    setOrdering(false);
    setDragFrom(null);
    setDragOver(null);
  };

  return (
    <section
      id="pgh-tracks"
      className="pgh-sec pgh-pop"
      aria-labelledby="pgh-h-tracks"
      style={{ zIndex: ordering ? 5 : "auto" }}
    >
      <div className="pgh-sec-head">
        <StepOrb n={4} state={cells.length ? "done" : "later"} />
        <h2 id="pgh-h-tracks" className="pgh-sec-title">
          Add tracks for haplotypes
        </h2>
        <span className="pgh-tag pgh-a">optional</span>
        <span className="pgh-track-count pgh-muted">{cells.length ? `${cells.length} added` : ""}</span>
        <button
          ref={orderButton}
          type="button"
          className="pgh-btn pgh-order-btn"
          onClick={() => (ordering ? closeOrder() : setOrdering(true))}
          aria-expanded={ordering}
          aria-controls="pgh-order"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
          </svg>
          Change order
        </button>
      </div>
      <div className="pgh-unfold">
        <div className="pgh-fold-in">
          <div className="pgh-tracks">
            {problem && (
              <p className="pgh-hint pgh-warm" role="alert">
                The HPRC's track list did not load, so there are no tracks to add: {problem}
              </p>
            )}
            <div className="pgh-table-glass pgh-grid-scroll">
              <div className="pgh-grid" style={{ ["--pgh-kinds" as string]: HOME_KINDS.length }}>
                <div className="pgh-grid-row pgh-head">
                  <span className="pgh-lbl">Row</span>
                  {HOME_KINDS.map((kind) => {
                    const column = kindColumn(list, reference, haps, cells, kind.id);
                    return (
                      <div className="pgh-kind" key={kind.id}>
                        <span className="pgh-kind-name">
                          <span className="pgh-swatch" style={{ background: LOOK[kind.id] }} />
                          {kind.name}
                        </span>
                        <span className="pgh-kind-platform pgh-kplat">{kind.platform}</span>
                        <button
                          type="button"
                          className="pgh-linkbtn"
                          onClick={() => onCells(column.toggled)}
                          disabled={column.can.length === 0}
                        >
                          {loading ? "…" : column.label}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {haps.map((hap) => (
                  <div className="pgh-grid-row pgh-appear" key={hap}>
                    <span className="pgh-rowtag">
                      <span className="pgh-dot" style={{ background: colourOf(colours, hap) }} />
                      {hap}
                    </span>
                    {HOME_KINDS.map((kind) => {
                      const state = cellState(list, reference, hap, kind.id, cells);
                      const label = `${kind.name} under ${hap}`;
                      const toggle = () => onCells(toggleCell(cells, cellKey(hap, kind.id)));
                      if (state === "on") {
                        return (
                          <div key={kind.id}>
                            <button type="button" className="pgh-cell pgh-in" onClick={toggle} aria-pressed={true} aria-label={label}>
                              <CheckIcon size={11} width={3.4} />
                              Added
                            </button>
                          </div>
                        );
                      }
                      if (state === "off") {
                        const count = list ? cellTracks(list, reference, hap, kind.id).length : 0;
                        return (
                          <div key={kind.id}>
                            <button
                              type="button"
                              className="pgh-cell"
                              onClick={toggle}
                              aria-pressed={false}
                              aria-label={label}
                              title={`${count} track${count === 1 ? "" : "s"}`}
                            >
                              + Add
                            </button>
                          </div>
                        );
                      }
                      return (
                        <div key={kind.id}>
                          <div className="pgh-none">{state === "loading" ? "…" : "No data"}</div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      {ordering && (
        <HangCard anchor={orderButton} onClose={closeOrder} id="pgh-order" labelledBy="pgh-h-order" className="pgh-order-card">
          <div className="pgh-hang-body pgh-tight">
            <div className="pgh-hang-head">
              <h3 id="pgh-h-order" className="pgh-hang-title">
                Row order
              </h3>
              <button
                type="button"
                className="pgh-go pgh-done-btn"
                onClick={() => {
                  closeOrder();
                  orderButton.current?.focus();
                }}
              >
                Done
              </button>
            </div>
            <span className="pgh-hang-note">Drag a row, or use its arrows.</span>
            <div className="pgh-order-rows">
              <div className="pgh-order-ref">
                <span className="pgh-order-grip-space" />
                <div className="pgh-order-bars">
                  <div aria-hidden="true" className="pgh-order-bar" style={{ background: "#5d6d8e" }} />
                  <span className="pgh-order-small">{reference} · reference</span>
                </div>
              </div>
              {haps.map((hap, index) => {
                const added = HOME_KINDS.filter((kind) => cells.includes(cellKey(hap, kind.id)));
                const dragging = dragFrom !== null;
                return (
                  <div
                    key={hap}
                    className={`pgh-drag-row${dragFrom === index ? " pgh-dragging" : ""}${dragging && dragOver === index && dragFrom !== index ? " pgh-over" : ""}`}
                    draggable
                    onDragStart={(event) => {
                      try {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", hap);
                      } catch {
                        /* A browser that refuses still reorders on the drop. */
                      }
                      setDragFrom(index);
                      setDragOver(index);
                    }}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragOver !== index) setDragOver(index);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const from = dragFrom;
                      setDragFrom(null);
                      setDragOver(null);
                      if (from !== null) onMove(from, index);
                    }}
                    onDragEnd={() => {
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                  >
                    <Grip />
                    <div className="pgh-order-bars">
                      <div aria-hidden="true" className="pgh-order-bar" style={{ background: colourOf(colours, hap) }} />
                      {added.map((kind) => (
                        <div key={kind.id} aria-hidden="true" className="pgh-order-strip" style={{ background: LOOK[kind.id] }} />
                      ))}
                      <span className="pgh-order-name">
                        {hap}
                        <span className="pgh-order-small">
                          {added.length ? ` · ${added.map((kind) => inSentence(kind.name)).join(", ")}` : ""}
                        </span>
                      </span>
                    </div>
                    <button type="button" className="pgh-tog" onClick={() => onMove(index, index - 1)} disabled={index === 0} aria-label={`Move ${hap} up`}>
                      ↑
                    </button>
                    <button
                      type="button"
                      className="pgh-tog"
                      onClick={() => onMove(index, index + 1)}
                      disabled={index === haps.length - 1}
                      aria-label={`Move ${hap} down`}
                    >
                      ↓
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </HangCard>
      )}
    </section>
  );
}
