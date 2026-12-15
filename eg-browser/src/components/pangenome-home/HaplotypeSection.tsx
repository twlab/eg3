import { useRef, useState } from "react";

import HangCard from "./HangCard";
import { StepOrb } from "./homeIcons";
import {
  colourOf,
  hapKey,
  menuEmptyText,
  menuOptions,
  pageAfterResize,
  pageOf,
  pagerItems,
  sampleState,
  searchSamples,
  sortSamples,
} from "./homeLogic";
import type { MenuOption, SampleRow } from "./homeLogic";

/* ══════════════════════════════════════════════════════════════════════════
   Section 3, Haplotypes: which haplotypes to draw as rows.

   The samples are listed in columns that read top to bottom, 10 or 20 to a
   page. A sample's name picks all its haplotypes, or takes them all off;
   #1 or #2 picks one. A picked haplotype is a solid blue chip with a ring
   round its sample's cell; a sample with every haplotype picked is greyed,
   with a green check on its corner.

   The search finds samples by name. Its dropdown lists the found samples'
   haplotypes not yet picked: the arrow keys move, Enter adds the lit one and
   keeps the text, so Enter again adds the next. "Selected N of M" opens a
   card of what is picked, each with a × to take it off.
   ══════════════════════════════════════════════════════════════════════════ */

const PER = [10, 20];

export default function HaplotypeSection({
  samples,
  haps,
  colours,
  onToggleHap,
  onToggleSample,
  onClear,
}: {
  /** The file's samples to pick from, by name. */
  samples: SampleRow[];
  /** The picked haplotypes, in row order. */
  haps: string[];
  colours: Record<string, number>;
  onToggleHap: (key: string) => void;
  onToggleSample: (row: SampleRow) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [lit, setLit] = useState(0);
  const [page, setPage] = useState(0);
  const [per, setPer] = useState(PER[0]);
  const [descending, setDescending] = useState(false);
  const [chosenOpen, setChosenOpen] = useState(false);
  const chosenButton = useRef<HTMLButtonElement>(null);

  const total = samples.reduce((sum, row) => sum + row.haplotypes.length, 0);
  const found = sortSamples(searchSamples(samples, query), descending);
  const shown = pageOf(found, page, per);
  const menuOpen = menu && query.trim().length > 0;
  const options = menuOpen ? menuOptions(found, haps, query) : [];
  const active = Math.min(lit, Math.max(0, options.length - 1));

  const add = (option: MenuOption) => {
    if (!haps.includes(option.key)) onToggleHap(option.key);
    setLit(0);
    setMenu(true);
  };
  const onSearchKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setMenu(true);
      setLit(Math.min(active + 1, Math.max(0, options.length - 1)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setLit(Math.max(active - 1, 0));
    } else if (event.key === "Enter") {
      if (options.length) {
        event.preventDefault();
        add(options[active]);
      }
    } else if (event.key === "Escape" && menuOpen) {
      /* Esc closes the list and keeps the text; the browser would empty a
         search field. With the list closed, Esc is the browser's. */
      event.preventDefault();
      setMenu(false);
    }
  };

  return (
    <section
      id="pgh-haps"
      className="pgh-sec pgh-pop"
      aria-labelledby="pgh-h-haps"
      /* Above the sections after it while something of it hangs over them. */
      style={{ zIndex: menuOpen || chosenOpen ? 5 : "auto" }}
    >
      <div className="pgh-sec-head">
        <StepOrb n={3} state={haps.length ? "done" : "now"} />
        <h2 id="pgh-h-haps" className="pgh-sec-title">
          Haplotypes
        </h2>
        <span className="pgh-search">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M16.5 16.5L21 21" />
          </svg>
          <input
            id="pgh-find"
            className="pgh-field"
            type="search"
            placeholder="Search samples, e.g. HG002"
            aria-label="Search samples"
            role="combobox"
            aria-expanded={menuOpen}
            aria-controls="pgh-find-list"
            aria-autocomplete="list"
            aria-activedescendant={menuOpen && options.length ? `pgh-opt-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
              setMenu(true);
              setLit(0);
            }}
            onKeyDown={onSearchKey}
            onFocus={() => setMenu(true)}
            onBlur={() => setMenu(false)}
          />
          {menuOpen && (
            <div id="pgh-find-list" className="pgh-menu" role="listbox" aria-label="Haplotypes to add">
              {options.map((option, index) => (
                <div
                  key={option.key}
                  id={`pgh-opt-${index}`}
                  className={`pgh-mopt${index === active ? " pgh-on" : ""}`}
                  role="option"
                  aria-selected={index === active}
                  /* Before the field loses the focus, which closes the list. */
                  onMouseDown={(event) => {
                    event.preventDefault();
                    add(option);
                  }}
                >
                  <b>{option.sample}</b>
                  <span className="pgh-tag">#{option.haplotype}</span>
                  <span className="pgh-mhint">Enter ↵</span>
                </div>
              ))}
              {options.length === 0 && <div className="pgh-mnone">{menuEmptyText(found)}</div>}
              <div className="pgh-mfoot">↑ ↓ move · Enter add · Esc close</div>
            </div>
          )}
        </span>
        <button
          ref={chosenButton}
          type="button"
          className="pgh-btn"
          onClick={() => {
            setChosenOpen(!chosenOpen);
            setMenu(false);
          }}
          aria-expanded={chosenOpen}
          aria-controls="pgh-chosen-card"
        >
          Selected
          <span className={`pgh-count${haps.length ? "" : " pgh-zero"}`}>{haps.length}</span>
          of {total}
        </button>
      </div>
      <div className="pgh-unfold">
        <div className="pgh-fold-in">
          <div className="pgh-haps">
            <div className="pgh-table-glass pgh-samples">
              <div className="pgh-cells">
                {shown.rows.map((row) => {
                  const state = sampleState(haps, row);
                  const all = state === "full";
                  const word = row.haplotypes.length > 1 ? "both" : "it";
                  return (
                    /* A slot, so the cell's corner check has room above it inside its
                       column (see .pgh-scell-slot). */
                    <div className="pgh-scell-slot" key={row.sample}>
                      <div className={`pgh-scell${state ? ` pgh-${state}` : ""}`}>
                        <button
                          type="button"
                          className="pgh-sname"
                          onClick={() => onToggleSample(row)}
                          aria-pressed={all}
                          aria-label={`${row.sample}, ${row.haplotypes.length > 1 ? "both haplotypes" : "its haplotype"}`}
                          title={`${all ? "Remove" : "Pick"} ${word}`}
                        >
                          {row.sample}
                        </button>
                        <span className="pgh-pills">
                          {row.haplotypes.map((n) => {
                            const key = hapKey(row.sample, n);
                            const on = haps.includes(key);
                            return (
                              <button
                                key={key}
                                type="button"
                                className={`pgh-tog${on ? " pgh-on" : ""}`}
                                onClick={() => onToggleHap(key)}
                                aria-pressed={on}
                                aria-label={`${row.sample} #${n}`}
                              >
                                #{n}
                              </button>
                            );
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {found.length === 0 && <div className="pgh-nomatch">No sample matches “{query}”.</div>}
            </div>
            <div className="pgh-list-foot">
              <span className="pgh-list-tools">
                <span className="pgh-tool">
                  <span id="pgh-l-sort" className="pgh-lbl">
                    Sort
                  </span>
                  <button
                    type="button"
                    className="pgh-tog"
                    onClick={() => {
                      setDescending(!descending);
                      setPage(0);
                    }}
                    aria-describedby="pgh-l-sort"
                  >
                    {descending ? "Z–A" : "A–Z"}
                  </button>
                </span>
                <span className="pgh-tool">
                  <span id="pgh-l-per" className="pgh-lbl">
                    Show
                  </span>
                  <span className="pgh-tool-group" role="group" aria-labelledby="pgh-l-per">
                    {PER.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`pgh-tog${per === n ? " pgh-on" : ""}`}
                        onClick={() => {
                          setPage(pageAfterResize(shown.page, per, n));
                          setPer(n);
                        }}
                        aria-pressed={per === n}
                      >
                        {n}
                      </button>
                    ))}
                  </span>
                </span>
                <nav className="pgh-pager" aria-label="Pages of samples">
                  <button
                    type="button"
                    className="pgh-tog pgh-pg"
                    onClick={() => setPage(Math.max(0, shown.page - 1))}
                    disabled={shown.page === 0}
                    aria-label="Previous page"
                  >
                    ‹
                  </button>
                  {pagerItems(shown.page, shown.pageCount).map((item, index) =>
                    item === null ? (
                      <span key={`gap-${index}`} className="pgh-pager-gap pgh-pggap" aria-hidden="true">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className={`pgh-tog pgh-pg${item === shown.page ? " pgh-on" : ""}`}
                        onClick={() => setPage(item)}
                        aria-current={item === shown.page ? "page" : undefined}
                        aria-label={`Page ${item + 1}`}
                      >
                        {item + 1}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="pgh-tog pgh-pg"
                    onClick={() => setPage(Math.min(shown.pageCount - 1, shown.page + 1))}
                    disabled={shown.page >= shown.pageCount - 1}
                    aria-label="Next page"
                  >
                    ›
                  </button>
                </nav>
              </span>
            </div>
          </div>
        </div>
      </div>
      {chosenOpen && (
        <HangCard
          anchor={chosenButton}
          onClose={() => setChosenOpen(false)}
          id="pgh-chosen-card"
          labelledBy="pgh-h-chosen"
          className="pgh-chosen-card"
          align="left"
        >
          <div className="pgh-hang-body pgh-tight">
            <div className="pgh-hang-head">
              <h3 id="pgh-h-chosen" className="pgh-hang-title">
                Selected haplotypes · {haps.length}
              </h3>
              <span className="pgh-hang-tools">
                {haps.length > 0 && (
                  <button type="button" className="pgh-linkbtn pgh-warm" onClick={onClear}>
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  className="pgh-btn pgh-closen pgh-close"
                  onClick={() => {
                    setChosenOpen(false);
                    chosenButton.current?.focus();
                  }}
                  aria-label="Close"
                >
                  ×
                </button>
              </span>
            </div>
            <div className="pgh-htags">
              {haps.map((key) => (
                <span className="pgh-htag" key={key}>
                  <span className="pgh-dot" style={{ background: colourOf(colours, key) }} />
                  {key}
                  <button type="button" className="pgh-x" onClick={() => onToggleHap(key)} aria-label={`Remove ${key}`}>
                    ×
                  </button>
                </span>
              ))}
            </div>
            {haps.length === 0 && (
              <span className="pgh-hang-note">
                Nothing picked yet. Click a name for both haplotypes, or #1 / #2 for one.
              </span>
            )}
          </div>
        </HangCard>
      )}
    </section>
  );
}
