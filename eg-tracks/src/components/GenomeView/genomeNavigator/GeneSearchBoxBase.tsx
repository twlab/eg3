import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type Gene from "../../../models/Gene";
import type { ITrackModel } from "../../../types/track-container";
import { reloadGeneSearch } from "../../../geneSearch/isoforms";
import { onIndexReload } from "../../../geneSearch/indexClient";
import { preloadSource, referenceGenes, searchTrack } from "../../../geneSearch/query";
import {
  geneSearchTabs, position, sameLocus, type Choice, type Match, type SearchTab,
} from "../../../geneSearch/sources";
import GeneSearchTabs from "./GeneSearchTabs";
import IsoformSelection from "./IsoformSelection";
import "./GeneSearchBox.css";

interface Props {
  genomeConfig: any;
  onGeneSelected: (gene: Gene) => void;
  tracks?: ITrackModel[];
  customGenome?: boolean;
  genomeId?: string;
  simpleMode?: boolean;
  tabs?: SearchTab[];
  renderFooter?: (tab?: SearchTab) => ReactNode;
  color: string;
  background: string;
}

interface SearchState {
  choices: Choice[];
  pending?: boolean;
  failed?: boolean;
}

const EMPTY: SearchState = { choices: [] };
const PAGE = 30;
const NO_TRACKS: ITrackModel[] = [];

export default function GeneSearchBoxBase(props: Props) {
  const { tracks = NO_TRACKS, genomeConfig, genomeId, customGenome, simpleMode } = props;
  const genome = genomeConfig.genome.getName();
  const { annotationTracks, defaultTracks } = genomeConfig;
  const tabs = useMemo(() => props.tabs ??
    geneSearchTabs(annotationTracks, tracks, genome, genomeId, customGenome, defaultTracks),
    [props.tabs, annotationTracks, defaultTracks, tracks, genome, genomeId, customGenome]);
  if (!tabs.length) {
    return (<>
      <div className="eg-no-gene-search" role="status" style={{ color: props.color }}>
        Gene search is unavailable for <strong>{genome}</strong>.{" "}
        {!simpleMode && "You can still enter coordinates in Region search. "}
        Add a searchable refBed track from{" "}
        <a href="https://epgg.github.io/tracks/local-tracks"
          target="_blank" rel="noopener noreferrer">your computer</a> or{" "}
        <a href="https://epgg.github.io/tracks/searchable-refbed#remote"
          target="_blank" rel="noopener noreferrer">a URL</a>.
      </div>
      {props.renderFooter?.()}
    </>);
  }
  // Never carry a private search term across an assembly or source change.
  const key = JSON.stringify([genome, genomeId, customGenome, tabs]);
  return <SearchPanel key={key} {...props} tabs={tabs} />;
}

function SearchPanel({
  genomeConfig, onGeneSelected, color, background, simpleMode = false, tabs, renderFooter,
}: Props & { tabs: SearchTab[] }) {
  const genome = genomeConfig.genome.getName();
  const chromosomes = genomeConfig.navContext._featuresForChr;
  const [selected, setSelected] = useState(0);
  const { source, label } = tabs[selected];
  const downloads = useRef<AbortController | null>(null);
  const compare = useRef<Match | undefined>(undefined);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Choice>();
  const [state, setState] = useState(EMPTY);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [retry, setRetry] = useState(0);
  const [refresh, setRefresh] = useState<"pending" | "failed" | "done">();
  const [short, setShort] = useState(false);
  const id = useId();
  const listId = id + "-list";
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const query = text.trim();
  const eligible = query.length >= 3 || (short && query.length > 0);
  const searching = open && eligible && (!!source || !choice) &&
    refresh !== "pending" && refresh !== "failed";
  const show = searching && !choice;
  const results = state.choices.slice(0, limit);
  const similar = results[0]?.rank === 4;
  const hasTabs = !simpleMode && (!!source || tabs.length > 1);

  function reset(value: string) {
    compare.current = undefined;
    setText(value);
    setChoice(undefined);
    setState(EMPTY);
    setActive(-1);
    setShort(false);
    setLimit(PAGE);
    setOpen(true);
  }

  function changeTab(index: number, pointer: boolean) {
    if (index !== selected) {
      const next = tabs[index].source;
      // Never submit a local annotation search to the public service.
      reset(next ? text : "");
      setSelected(index);
      if (next) {
        setShort(short);
        compare.current = choice?.match;
      }
    }
    if (pointer) input.current?.focus();
  }

  function choose(item: Choice) {
    setChoice(item);
    setActive(-1);
  }

  useEffect(() => {
    // Keep an in-flight file alive while typing. Leaving the tab releases
    // this reader without interrupting the primary genome's idle preload.
    const ctrl = new AbortController();
    downloads.current = ctrl;
    return () => ctrl.abort();
  }, [selected]);

  const namesUrl = source?.namesUrl;
  const indexAdvice = source?.local
    ? "Check the .names.tsv.gz file and re-add all three files if needed. "
    : "Check the search index URL, format and CORS. ";
  useEffect(() => {
    setRefresh(undefined);
    if (!namesUrl || !source) return;
    let current: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onIndexReload(namesUrl, () => {
      current?.abort();
      clearTimeout(timer);
      current = new AbortController();
      const { signal } = current;
      compare.current = undefined;
      setChoice(undefined);
      setActive(-1);
      setLimit(PAGE);
      setState(EMPTY);
      setRefresh("pending");
      // A hidden annotation has no track row. Fetch now even if the
      // search box is empty. Other releases keep their warm indexes.
      preloadSource(source, signal).then(() => {
        if (signal.aborted) return;
        setRefresh("done");
        setRetry(n => n + 1);
        timer = setTimeout(() => setRefresh(undefined), 2000);
      }, () => {
        if (!signal.aborted) setRefresh("failed");
      });
    });
    return () => {
      unsubscribe();
      current?.abort();
      clearTimeout(timer);
    };
  }, [namesUrl, source]);

  useEffect(() => {
    // Selecting another tab before typing also warms that index. The first
    // tab is handled by the genome preload and never warms a hub on its own.
    if (selected && source && !eligible) {
      void preloadSource(source, downloads.current!.signal).catch(() => {});
    }
  }, [selected, source, eligible]);

  useEffect(() => {
    if (!searching) return;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    setState({ choices: [], pending: true });
    setActive(-1);
    const timer = setTimeout(async () => {
      try {
        const choices: Choice[] = source
          ? await searchTrack(source, chromosomes, query, source.kind ? signal : downloads.current!.signal)
          : (await referenceGenes(genome, query, false, signal))
              .filter(s => typeof s === "string").map(symbol => ({ symbol, rank: 0 }));
        if (signal.aborted) return;
        setState({ choices });
        if (compare.current) {
          setChoice(sameLocus(compare.current, choices));
          compare.current = undefined;
        }
      } catch {
        if (!signal.aborted) setState({ choices: [], failed: true });
      }
    }, 150);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [searching, source, text, query, chromosomes, genome, retry]);

  useEffect(() => {
    if (show && active >= 0) {
      // The embedded track viewer renders this list inside a shadow root.
      list.current?.children[active]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active, show]);

  const dark = color?.toLowerCase() === "#e2e8f0" || color === "white";
  return (<>
    <div className={"eg-genes" + (dark ? " eg-genes-dark" : "")} style={{ color }}>
      {simpleMode && (
        <div className="eg-gene-source">
          <select aria-label="Gene source" value={selected} title={label}
            onChange={e => changeTab(Number(e.target.value), false)}>
            {tabs.map((tab, i) => <option key={i} value={i}>{tab.label}</option>)}
          </select>
          {source && <button type="button" disabled={refresh === "pending"}
            onClick={() => reloadGeneSearch(source)}>Reload index</button>}
        </div>
      )}
      <input type="search" role="combobox" aria-label={source ? "Gene symbol or ID" : "Gene symbol"}
        placeholder={source?.kind === "biggenepred" ? "Gene symbol or transcript ID" : source ? "Gene symbol, gene ID or transcript ID" : "Gene symbol"}
        value={text} ref={input} autoFocus={!simpleMode} autoComplete="off" spellCheck={false}
        aria-autocomplete="list" aria-expanded={show && !!results.length}
        aria-controls={show && results.length ? listId : undefined}
        aria-activedescendant={show && results[active] ? listId + "-" + active : undefined}
        onFocus={() => { if (!choice) setOpen(true); }}
        onChange={e => reset(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && (choice || show)) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            setActive(-1);
            setChoice(undefined);
            compare.current = undefined;
          } else if (show && results.length && ["ArrowUp", "ArrowDown"].includes(e.key)) {
            e.preventDefault();
            setActive(e.key === "ArrowDown" ? (active + 1) % results.length :
              active < 1 ? results.length - 1 : active - 1);
          } else if (e.key === "Enter" && query) {
            e.preventDefault();
            if (show && results[active]) choose(results[active]);
            else if (!source) choose({ symbol: query, rank: 0 });
            else if (show && !state.pending && !similar && results.length &&
              (results.length === 1 || (results[0].rank <= 1 && results[1].rank > results[0].rank))) {
              choose(results[0]);
            } else { setOpen(true); setShort(true); setChoice(undefined); }
          }
        }}
      />
      {hasTabs && <GeneSearchTabs id={id} tabs={tabs} selected={selected} onSelect={changeTab}
        onReload={source ? () => reloadGeneSearch(source) : undefined}
        reloading={refresh === "pending"} />}
      {source && refresh && <div role="status" className="eg-genes-status">
        {refresh === "pending" ? "Reloading search index…" : refresh === "done" ? "Search index reloaded." : <>
          Could not reload the search index. {indexAdvice}
          <button type="button" onClick={() => reloadGeneSearch(source)}>Retry</button>
        </>}
      </div>}
      <div id={id + "-panel"} role={hasTabs ? "tabpanel" : undefined}
        aria-labelledby={hasTabs ? id + "-tab-" + selected : undefined}>
        <div role="status">
          {show && <div className="eg-genes-status">
            {state.pending || state === EMPTY ? "Searching " + label + "…" : state.failed ? (
              <span>Could not load {label}.{" "}
                {source && indexAdvice}
                <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button>
              </span>
            ) : similar ? "Similar symbols" : !results.length ? "No matching genes in " + label + "." : ""}
          </div>}
          {show && !!results.length && <span className="eg-genes-hint">
            {results.length < state.choices.length && `Showing ${results.length} of `}
            {state.choices.length} {state.choices.length === 1 ? "match" : "matches"} in {label}.
            Use the Up and Down arrows to choose a gene, then press Enter to see transcripts.
          </span>}
        </div>
        {show && !!results.length && <>
          <div ref={list} role="listbox" aria-label="Matching genes" id={listId} tabIndex={-1} className="eg-genes-hits">
            {results.map(({ match, symbol, trix }, i) => (
              <button type="button" key={i} id={listId + "-" + i} role="option" tabIndex={-1}
                aria-selected={active === i} onClick={event => {
                  if (event.detail === 0) input.current?.focus({ preventScroll: true });
                  choose(results[i]);
                }}>
                <span><strong>{symbol}</strong>
                  {match && <small>{match.hit.matched !== symbol ? match.hit.matched : match.hit.geneId}</small>}
                </span>
                {trix && <span className="eg-genes-hit-meta">
                  {trix.ids.length} transcript{trix.ids.length === 1 ? "" : "s"}
                </span>}
                {match && <span className="eg-genes-hit-meta">
                  {position(match.chr, match.hit.start, match.hit.end)} ({match.hit.strand})
                </span>}
              </button>
            ))}
          </div>
          {state.choices.length > limit && <button type="button" className="eg-genes-more"
            onClick={event => {
              if (event.detail === 0) {
                input.current?.focus({ preventScroll: true });
                setActive(limit);
              }
              setLimit(n => n + PAGE);
            }}>Show more loci ({state.choices.length - limit})</button>}
        </>}
        {choice && <IsoformSelection geneName={choice.symbol} match={choice.match} trix={choice.trix}
          onGeneSelected={gene => {
            if (simpleMode) {
              // The transcript button is about to disappear. Avoid reopening
              // a touch keyboard after a tap.
              if (input.current?.parentElement?.querySelector(":focus-visible")) input.current.focus();
              setChoice(undefined);
              setOpen(false);
            }
            onGeneSelected(gene);
          }}
          onBack={() => { setChoice(undefined); setOpen(true); input.current?.focus(); }}
          color={color} background={background} simpleMode={simpleMode} genomeConfig={genomeConfig} />}
      </div>
    </div>
    {renderFooter?.(tabs[selected])}
  </>);
}
