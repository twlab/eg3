import { useEffect, useId, useMemo, useRef, useState } from "react";
import type Gene from "../../../models/Gene";
import type { ITrackModel } from "../../../types/track-container";
import { referenceGenes, searchTracks, type SearchState } from "../../../geneSearch/query";
import { position, searchSources, type Choice, type Source } from "../../../geneSearch/sources";
import IsoformSelection from "./IsoformSelection";
import "./GeneSearchBox.css";

interface Props {
  genomeConfig: any;
  onGeneSelected: (gene: Gene) => void;
  tracks?: ITrackModel[];
  customGenome?: boolean;
  genomeId?: string;
  simpleMode?: boolean;
  color: string;
  background: string;
}

const EMPTY: SearchState = { choices: [], failed: [], pending: 0 };
const PAGE = 30;
const NO_TRACKS: ITrackModel[] = [];

export default function GeneSearchBoxBase(props: Props) {
  const { tracks = NO_TRACKS, genomeConfig, genomeId, customGenome } = props;
  const genome = genomeConfig.genome.getName();
  const sources = useMemo(() => searchSources(tracks, genome, genomeId), [tracks, genome, genomeId]);
  // Never carry a search term or a menu index across a change of assembly or tracks.
  const key = JSON.stringify([genome, genomeId, customGenome, sources]);
  return <SearchPanel key={key} {...props} sources={sources} />;
}

function SearchPanel({
  genomeConfig, onGeneSelected, color, background, simpleMode = false, sources, customGenome,
}: Props & { sources: Source[] }) {
  const genome = genomeConfig.genome.getName();
  const chromosomes = genomeConfig.navContext._featuresForChr;
  const [scope, setScope] = useState(customGenome ? "0" : "reference");
  const reference = !customGenome && scope === "reference";
  const downloads = useRef<AbortController | null>(null);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Choice>();
  const [state, setState] = useState(EMPTY);
  const [focused, setFocused] = useState<Choice>();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [retry, setRetry] = useState(0);
  const [short, setShort] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const query = text.trim();
  const eligible = query.length >= 3 || (short && query.length > 0);
  const searching = open && eligible && !(choice && reference);
  const show = searching && !choice;
  // Preserve a selection made while other tracks were still downloading.
  const first = choice?.matches[0];
  const expanded = first && state.choices.find(c => c.matches.includes(first));
  const matches = expanded && first
    ? [...choice!.matches, ...expanded.matches.filter(m => !choice!.matches.includes(m))]
    : choice?.matches;

  const results = state.choices.slice(0, limit);
  // A new track may insert a higher-ranked result while using the arrow keys.
  const active = focused ? results.findIndex(item =>
    item === focused || item.matches.includes(focused.matches[0])) : -1;

  function reset(value: string) {
    setText(value);
    setChoice(undefined);
    setState(EMPTY);
    setFocused(undefined);
    setShort(false);
    setLimit(PAGE);
    setOpen(true);
  }

  function choose(item: Choice) {
    setChoice(item);
    setOpen(!reference);
    setFocused(undefined);
  }

  useEffect(() => {
    // Query changes reuse the same in-flight files. Changing tracks or
    // leaving the search releases outstanding downloads.
    const ctrl = new AbortController();
    downloads.current = ctrl;
    return () => ctrl.abort();
  }, [scope, sources, searching]);

  useEffect(() => {
    if (!searching) return;
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    const targets = scope === "all" ? sources : sources.slice(+scope, +scope + 1);
    setState({ ...EMPTY, pending: reference ? 1 : targets.length });
    const timer = setTimeout(async () => {
      if (!reference) {
        await searchTracks(targets, chromosomes, query, signal, partial => {
          setState(partial);
        }, downloads.current!.signal);
        return;
      }
      try {
        const hits = await referenceGenes(genome, query, false, signal);
        if (!signal.aborted) {
          const choices = hits.filter(s => typeof s === "string")
            .map(symbol => ({ symbol, rank: 0, matches: [] }));
          setState({ ...EMPTY, choices });
        }
      } catch {
        if (!signal.aborted) setState({ ...EMPTY, failed: ["Reference genes"] });
      }
    }, 150);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [searching, scope, sources, text, query, chromosomes, genome, retry, reference]);

  useEffect(() => {
    if (show && active >= 0) {
      document.getElementById(listId + "-" + active)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, show, listId]);

  if (!reference && !sources.length) {
    return <small>Add a refBed track with a gene search index to search this genome.</small>;
  }
  const similar = results[0]?.rank === 4;
  const dark = color?.toLowerCase() === "#e2e8f0" || color === "white";
  return (
    <div className={"eg-genes" + (dark ? " eg-genes-dark" : "")} style={{ color }}>
      {!!sources.length && (
        <label className="eg-genes-source">Search in
          <select value={scope} onChange={e => {
            const next = e.target.value;
            setScope(next);
            // Don't send a term from an indexed track to the public service.
            reset(next === "reference" ? "" : text);
            input.current?.focus();
          }}>
            {!customGenome && <option value="reference">Reference genes</option>}
            {sources.length > 1 && <option value="all">All indexed tracks ({sources.length})</option>}
            {sources.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
          </select>
        </label>
      )}
      <input type="search" role="combobox" aria-label={reference ? "Gene symbol" : "Gene symbol or ID"}
        placeholder={reference ? "Gene symbol" : "Gene symbol, gene ID or transcript ID"}
        value={text} ref={input} autoFocus autoComplete="off" spellCheck={false}
        aria-autocomplete="list" aria-expanded={show && !!results.length}
        aria-controls={show ? listId : undefined}
        aria-activedescendant={show && results[active] ? listId + "-" + active : undefined}
        onFocus={() => { if (!choice) setOpen(true); }}
        onChange={e => reset(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && (choice || show)) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            setChoice(undefined);
          } else if (show && results.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
            e.preventDefault();
            setFocused(results[e.key === "ArrowDown" ? (active + 1) % results.length :
              active < 1 ? results.length - 1 : active - 1]);
          } else if (e.key === "Enter" && query) {
            e.preventDefault();
            if (show && results[active]) choose(results[active]);
            else if (reference) choose({ symbol: query, rank: 0, matches: [] });
            else if (show && !state.pending && !similar && results.length &&
              (results.length === 1 || (results[0].rank <= 1 && results[1].rank > results[0].rank))) {
              choose(results[0]);
            } else { setOpen(true); setShort(true); setChoice(undefined); }
          }
        }}
      />
      {show && <>
        <div className="eg-genes-status" role="status">
          {state.pending ? (reference ? "Searching…" : "Searching… " + state.pending + " remaining") : similar ? "Similar symbols" :
            results.length ? "" : !state.failed.length ? "No matching genes." : ""}
          {!!state.failed.length && <span>Could not load {state.failed.join(", ")}.{" "}
            {!reference && "Check the search index URL, format and CORS. "}
            <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></span>}
        </div>
        <div role="listbox" aria-label="Matching genes" id={listId} className="eg-genes-hits">
          {results.map((item, i) => {
            const first = item.matches[0];
            return (
              <button type="button" key={i} id={listId + "-" + i} role="option"
                aria-selected={active === i} onClick={() => choose(item)}>
                <span><strong>{item.symbol}</strong>
                  {first && <small>{first.hit.matched !== item.symbol ? first.hit.matched : first.hit.geneId}</small>}
                </span>
                {first && <span className="eg-genes-hit-meta">
                  {item.matches.length > 1 ? item.matches.length + " tracks" : first.source.label}
                  <small>{position(item.chr!, item.start!, item.end!)}</small>
                </span>}
              </button>
            );
          })}
        </div>
        {state.choices.length > limit && <button type="button" className="eg-genes-more"
          onClick={() => setLimit(n => n + PAGE)}>Show more loci ({state.choices.length - limit})</button>}
      </>}
      {choice && <IsoformSelection geneName={choice.symbol} matches={matches}
        onGeneSelected={gene => {
          if (simpleMode) { setChoice(undefined); setOpen(false); }
          onGeneSelected(gene);
        }}
        onBack={() => { setChoice(undefined); setOpen(true); input.current?.focus(); }}
        color={color} background={background} simpleMode={simpleMode} genomeConfig={genomeConfig} />}
    </div>
  );
}
