import { useRef, useState } from "react";

import HangCard from "./HangCard";
import { ChevronIcon, InfoIcon, LinkIcon, StepOrb, UploadIcon } from "./homeIcons";
import type { HomeDatabase } from "./homeDatabases";

/* ══════════════════════════════════════════════════════════════════════════
   Section 1, Choose a pangenome: the hosted pangenomes as raised glass
   buttons, side by side in a panel that takes the width - each lifts under
   the pointer and sinks when pressed, and the chosen one keeps the
   light-blue selection. "Load data" - a URL, or a file from disk - is a
   slim button beside them until it is clicked: then it opens to half the
   width, with the steps to make a database of one's own on a card that
   hangs from its button, and a × to fold it again.

   Once a pangenome is chosen the section folds to one line: its name and
   what is in it. The chevron, or a click anywhere on the folded section,
   opens it again.
   ══════════════════════════════════════════════════════════════════════════ */

/** What the folded line and a card say is in a pangenome. */
export interface DataTags {
  haplotypes: number;
  references: string[];
}

function Tags({ tags }: { tags: DataTags }) {
  return (
    <>
      <span className="pgh-tag">
        <b>{tags.haplotypes.toLocaleString("en-US")}</b> haplotype{tags.haplotypes === 1 ? "" : "s"}
      </span>
      {tags.references.map((reference) => (
        <span className="pgh-tag pgh-g" key={reference}>
          <b>{reference}</b>
        </span>
      ))}
    </>
  );
}

export default function DataSection({
  databases,
  chosenFile,
  name,
  tags,
  done,
  folded,
  onToggleFold,
  onPickCard,
  onOpenUrl,
  onOpenFile,
}: {
  databases: HomeDatabase[];
  /** The chosen card's file name; null when none is, or what is open came
      by a URL or from disk. */
  chosenFile: string | null;
  /** The chosen pangenome's name; null when none is chosen. */
  name: string | null;
  /** What is in it, once that is known. */
  tags: DataTags | null;
  /** It has opened. */
  done: boolean;
  folded: boolean;
  onToggleFold: () => void;
  onPickCard: (database: HomeDatabase) => void;
  onOpenUrl: (address: string) => void;
  onOpenFile: (file: File) => void;
}) {
  const [url, setUrl] = useState("");
  /* "Load data" starts folded to a button; opened, it takes half the width. */
  const [loadOpen, setLoadOpen] = useState(false);
  const [steps, setSteps] = useState(false);
  const [over, setOver] = useState(false);
  const howTo = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const chosen = name !== null;
  const summary = chosen && folded;

  return (
    <section
      id="pgh-data"
      className="pgh-sec"
      aria-labelledby="pgh-h-data"
      style={{ zIndex: steps ? 5 : "auto" }}
    >
      <div className="pgh-sec-head">
        <StepOrb n={1} state={done ? "done" : "now"} />
        <h2 id="pgh-h-data" className="pgh-sec-title">
          Choose a pangenome
        </h2>
        {summary && (
          <span className="pgh-summary pgh-appear">
            <span className="pgh-summary-name">{name}</span>
            {tags && <Tags tags={tags} />}
          </span>
        )}
        {chosen && (
          <button
            type="button"
            className={`pgh-chev${folded ? "" : " pgh-open"}`}
            onClick={() => {
              setSteps(false);
              onToggleFold();
            }}
            aria-expanded={!folded}
            aria-controls="pgh-chooser"
            aria-label={folded ? "Open the pangenome choices" : "Close the pangenome choices"}
            /* Folded, the cover below is the one button to open it. */
            tabIndex={folded ? -1 : 0}
          >
            <ChevronIcon />
          </button>
        )}
      </div>
      {summary && (
        <button
          type="button"
          className="pgh-sec-cover"
          onClick={onToggleFold}
          aria-expanded={false}
          aria-controls="pgh-chooser"
          aria-label="Open the pangenome choices"
        />
      )}
      <div id="pgh-chooser" className={`pgh-fold${summary ? " pgh-shut" : ""}`}>
        {/* pgh-chooser-box: the chooser inside asks this box's width, to
            stack where it is narrow. */}
        <div className="pgh-fold-in pgh-chooser-box">
          <div className="pgh-chooser">
            <div className="pgh-inner pgh-pg-list">
              <h3 className="pgh-sub">Available pangenomes</h3>
              <div className="pgh-pg-cards">
                {databases.map((database) => (
                  <button
                    key={database.file}
                    type="button"
                    className={`pgh-card${chosenFile === database.file ? " pgh-sel" : ""}`}
                    onClick={() => onPickCard(database)}
                    aria-pressed={chosenFile === database.file}
                    title={database.url}
                    data-pgv-db={database.file}
                  >
                    <span className="pgh-pname">{database.title}</span>
                    {/* The tags in a row under the name (2026-12-14 night). */}
                    <span className="pgh-ptags">
                      <Tags tags={database} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {/* Folded or open, the column takes a dropped file. */}
            <div
              className={`pgh-loadcol${loadOpen ? " pgh-open" : ""}${over ? " pgh-over" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                const file = event.dataTransfer.files[0];
                if (file) onOpenFile(file);
              }}
            >
              {!loadOpen ? (
                <button
                  type="button"
                  className="pgh-loadbtn"
                  onClick={() => setLoadOpen(true)}
                  aria-expanded={false}
                  aria-controls="pgh-loadbody"
                  /* For the tests: the way to the URL field. */
                  data-pgv-load=""
                >
                  <UploadIcon size={18} />
                  <span className="pgh-lbtext">
                    <span className="pgh-ltitle">Load data</span>
                    <span className="pgh-loadbtn-note pgh-lnote">From a URL or a file</span>
                  </span>
                </button>
              ) : (
                <div id="pgh-loadbody" className="pgh-inner pgh-loadp pgh-load">
                  <div className="pgh-load-head">
                    <h3 className="pgh-sub">Load data</h3>
                    <span className="pgh-load-tools">
                      <button
                        ref={howTo}
                        type="button"
                        className="pgh-btn"
                        onClick={() => setSteps(!steps)}
                        aria-expanded={steps}
                        aria-controls="pgh-make"
                      >
                        <InfoIcon />
                        How to create a gbz.db
                      </button>
                      <button
                        type="button"
                        className="pgh-btn pgh-closen pgh-hide"
                        onClick={() => {
                          setSteps(false);
                          setLoadOpen(false);
                        }}
                        aria-label="Hide Load data"
                      >
                        ×
                      </button>
                    </span>
                  </div>
                  <div className="pgh-lopt">
                    <label htmlFor="pgv-url" className="pgh-lopt-title">
                      <LinkIcon />
                      Remotely from URL
                    </label>
                    <form
                      className="pgh-url-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (url.trim()) onOpenUrl(url);
                      }}
                    >
                      <input
                        id="pgv-url"
                        className="pgh-field"
                        type="url"
                        placeholder="https://…/graph.gbz.db"
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                      />
                      <button type="submit" className="pgh-go">
                        Open
                      </button>
                    </form>
                  </div>
                  <div className="pgh-lopt">
                    <span className="pgh-lopt-title">
                      <UploadIcon />
                      Upload from computer
                    </span>
                    <div className="pgh-drop">
                      <span className="pgh-drop-words pgh-dropwords">
                        Drop a <span className="pgh-mono">.gbz.db</span> here
                      </span>
                      <button type="button" className="pgh-btn" onClick={() => fileInput.current?.click()}>
                        <UploadIcon />
                        Choose a file
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* The page's one file input, in the page whether "Load data" is open
          or folded: "Choose a file" clicks it, and a test hands it a file
          without opening anything. */}
      <input
        ref={fileInput}
        type="file"
        accept=".db"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          /* The same file picked again is a change too. */
          event.target.value = "";
          if (file) onOpenFile(file);
        }}
      />
      {steps && (
        <HangCard
          anchor={howTo}
          onClose={() => setSteps(false)}
          id="pgh-make"
          labelledBy="pgh-h-make"
          className="pgh-howto-card"
        >
          <div className="pgh-hang-body">
            <div className="pgh-hang-head">
              <h3 id="pgh-h-make" className="pgh-hang-title">
                How to create a gbz.db
              </h3>
              <button
                type="button"
                className="pgh-btn pgh-closex pgh-close"
                onClick={() => {
                  setSteps(false);
                  howTo.current?.focus();
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <ol className="pgh-steps">
              <li>
                <span className="pgh-orb pgh-mini pgh-info">1</span>
                <span className="pgh-step-line">
                  <b>Get a graph as .gbz.</b> HPRC's release graphs come as .gbz, or build one with vg.
                </span>
              </li>
              <li>
                <span className="pgh-orb pgh-mini pgh-info">2</span>
                <span className="pgh-step-block">
                  <b>Build gbz-base (needs Rust).</b>
                  <code className="pgh-code">
                    {"git clone https://github.com/jltsiren/gbz-base\ncd gbz-base && cargo build --release"}
                  </code>
                </span>
              </li>
              <li>
                <span className="pgh-orb pgh-mini pgh-info">3</span>
                <span className="pgh-step-block">
                  <b>Convert it.</b>
                  <code className="pgh-code">target/release/gbz2db graph.gbz</code>
                  <span>
                    It writes <span className="pgh-mono">graph.gbz.db</span> next to it.
                  </span>
                </span>
              </li>
              <li>
                <span className="pgh-orb pgh-mini pgh-info">4</span>
                <span className="pgh-step-line">
                  <b>Open it here.</b> Upload it, or put it on a server that answers range requests and allows this
                  site (CORS), and paste its link.
                </span>
              </li>
            </ol>
          </div>
        </HangCard>
      )}
    </section>
  );
}
