import { useMemo, useRef, useState, type ReactNode } from "react";
import { MagnifyingGlassIcon, ArrowTopRightOnSquareIcon } from "@heroicons/react/20/solid";
import type { ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "@/lib/redux/slices/browserSlice";
import { categories, categoriesFor, projectsFor, pageSize, type Project } from "@/lib/collections";
import { useCollectionSearch } from "./useCollectionSearch";
import { collectionTracks, fileRecord } from "./collectionTracks";
import type { PublicHub } from "./useHubAssemblies";
import type { useUcscDirectory } from "./useUcscDirectory";
import { UcscResults } from "./UcscDirectory";
import { trackGenome } from "./publicHubSearch";
import "./PublicSearch.css";

const preview = 3;
type Source = "All" | "WashU" | "UCSC" | "Loaded tracks" | Project;
type Catalog = ReturnType<typeof useCollectionSearch>[number];

interface Props {
  session: BrowserSession;
  query: string;
  onSearch: (query: string) => void;
  washu: PublicHub[];
  renderHub: (hub: PublicHub) => ReactNode;
  ucsc?: ReturnType<typeof useUcscDirectory>;
  loadedCount: number;
  renderLoaded: (preview?: number) => ReactNode;
  onAdd: (tracks: ITrackModel[]) => void;
}

export default function PublicSearch({
  session, query, onSearch, washu, renderHub, ucsc, loadedCount, renderLoaded, onAdd,
}: Props) {
  const { genomeId: genome, customGenome } = session;
  const [input, setInput] = useState("");
  const [source, setSource] = useState<Source>("All");
  const top = useRef<HTMLDivElement>(null);
  const projects = useMemo(() => projectsFor({ genomeId: genome, customGenome }), [genome, customGenome]);
  // Give 4DN a slot alongside the first ENCODE list on the initial search.
  const available = useMemo(() => [...projects].reverse().flatMap(project => categoriesFor(project, genome)), [projects, genome]);
  const catalogs = useCollectionSearch(genome, available, query);
  const present = new Set(session.tracks.filter(t => trackGenome(t, genome) === genome).map(t => t.url));
  const examples = genome === "hg38" && !customGenome ? ["heart", "K562 H3K27ac", "WTC-11 cardiac"] : [];
  const showResults = !!query && query === input.trim();
  const all = source === "All";
  const visible = (name: Source) => all || source === name;

  function submit(value: string) {
    setInput(value);
    setSource("All");
    onSearch(value.trim());
  }

  function select(name: Source) {
    ucsc?.cancelPending();
    setSource(name);
    top.current?.scrollIntoView({ block: "start" });
  }

  const counts: { name: Source; count: number; loading?: boolean; failed?: boolean }[] = [
    { name: "WashU", count: washu.length },
    ...(ucsc ? [{ name: "UCSC" as const, count: ucsc.count, loading: !ucsc.ready && !ucsc.failed, failed: ucsc.failed }] : []),
    { name: "Loaded tracks", count: loadedCount },
    ...projects.map(name => {
      const files = catalogs.filter(c => categoriesFor(name, genome).includes(c.category));
      return {
        name,
        count: files.reduce((sum, c) => sum + (c.matches?.count ?? 0), 0),
        loading: files.some(c => !c.matches && !c.error),
        failed: files.some(c => c.error),
      };
    }),
  ];
  const selected = counts.filter(item => visible(item.name));
  const loading = selected.some(item => item.loading);
  const failed = selected.some(item => item.failed);
  const total = selected.reduce((sum, item) => sum + item.count, 0);
  const hasHubs = selected.some(item => (item.name === "WashU" || item.name === "UCSC") && item.count);

  function more(name: Source, count: number) {
    return all && count > preview && <button className="public-more" onClick={() => select(name)}>
      Show all {count.toLocaleString()} {name === "Loaded tracks" ? "loaded tracks" : name + " hubs"}
    </button>;
  }

  return <div className="ucsc-ui public-search" ref={top}>
    <div className="ucsc-controls">
      <form role="search" onSubmit={event => { event.preventDefault(); submit(input); }}>
        <label>
          <MagnifyingGlassIcon aria-hidden="true" />
          <input autoFocus type="search" aria-label="Search public data" value={input}
            placeholder="Hub, sample, assay or accession"
            onChange={event => {
              const value = event.target.value;
              setInput(value);
              if (ucsc?.pending) ucsc.cancelPending();
              if (!value.trim()) submit("");
            }} />
        </label>
        <button className="ucsc-primary" type="submit" disabled={!input.trim()}>Search</button>
      </form>
      {showResults && <div className="public-sources" role="group" aria-label="Filter by source">
        <button aria-pressed={all} onClick={() => select("All")}>All</button>
        {counts.map(({ name, count, loading, failed }) =>
          <button key={name} aria-pressed={source === name} onClick={() => select(name)}>
            {name} <span>{loading ? "…" : count.toLocaleString() + (failed ? "*" : "")}</span>
          </button>)}
      </div>}
    </div>

    {!showResults ? <div className="public-intro">
      <strong>Search {genome} public data</strong>
      <p>{customGenome ? "Search hubs listed for this assembly and their loaded tracks." :
        <>Find WashU and UCSC hubs{projects.length > 0 && ", " + projects.join(" and ") + " files"} and tracks in loaded public hubs.</>}</p>
      {!!examples.length && <div className="public-examples">
        Try {examples.map(example => <button key={example} onClick={() => submit(example)}>{example}</button>)}
      </div>}
      <p>Your search stays in this browser. Load a hub to search its individual tracks.</p>
    </div> : <>
      <p role="status" className="ucsc-note">
        {genome} · {loading ? "Searching…" : failed ? "* Some results are unavailable." :
          total ? total.toLocaleString() + (total === 1 ? " match" : " matches") :
          "No matches. Try fewer words or load a hub to search its tracks."}
        {hasHubs && " · Load a hub to search its tracks."}
      </p>
      {visible("WashU") && washu.length > 0 && <section>
        <h3 className="ucsc-section">WashU hubs</h3>
        {washu.slice(0, all ? preview : undefined).map(renderHub)}
        {more("WashU", washu.length)}
      </section>}
      {visible("UCSC") && ucsc && (ucsc.count > 0 || ucsc.failed) && <>
        <UcscResults directory={ucsc} inline limit={all ? preview : undefined} />
        {more("UCSC", ucsc.count)}
      </>}
      {visible("Loaded tracks") && loadedCount > 0 && <section>
        <h3 className="ucsc-section">Loaded tracks</h3>
        {renderLoaded(all ? preview : undefined)}
        {more("Loaded tracks", loadedCount)}
      </section>}
      {catalogs.map(catalog => {
        const project = catalog.category === "4dn" ? "4DN" : "ENCODE";
        return visible(project) && <FileMatches key={query + catalog.category}
          {...{ catalog, project, genome, present, onAdd }} />;
      })}
    </>}
  </div>;
}

function FileMatches({ catalog, project, genome, present, onAdd }: {
  catalog: Catalog; project: Project; genome: string;
  present: Set<string | undefined>; onAdd: Props["onAdd"];
}) {
  const { category, matches, error, retry, setPage } = catalog;
  const [expanded, setExpanded] = useState(!!matches?.page);
  const section = useRef<HTMLElement>(null);
  const label = categories[category];
  const heading = project === "4DN" ? "4DN" : "ENCODE · " + label;
  if (error) return <div role="alert">
    Couldn’t load {heading}. {error} <button onClick={retry}>Retry {label}</button>
  </div>;
  if (!matches?.count) return null;
  const { rows, count, page } = matches;
  const start = page * pageSize;
  function turn(next: number) {
    setPage(next);
    section.current?.scrollIntoView({ block: "start" });
  }
  return <section ref={section}>
    <h3 className="ucsc-section">
      {heading}
      <span className="ucsc-total">{count.toLocaleString()} {count === 1 ? "file" : "files"}</span>
    </h3>
    {rows.slice(0, expanded ? undefined : preview).map(row => {
      const displayed = present.has(row.url);
      return <div className="ucsc-directory-row" key={row.url}>
        <div>
          <strong>{[row.sample, row.target].filter(Boolean).join(" · ") || row.experiment || row.accession}</strong>
          <p>{[row.assay, row.output, row.replicate].filter(Boolean).join(" · ")}</p>
          <div className="ucsc-links">
            <a href={fileRecord(project, row.accession)} target="_blank" rel="noopener noreferrer">
              {row.accession} <ArrowTopRightOnSquareIcon aria-hidden="true" />
            </a>
            <span>{[row.experiment, row.lab].filter(Boolean).join(" · ")}</span>
          </div>
        </div>
        <button className="ucsc-open" disabled={displayed}
          aria-label={(displayed ? "Displayed " : "Add ") + row.accession}
          onClick={() => onAdd(collectionTracks([row], project, genome))}>
          {displayed ? "Displayed" : "+ Add"}
        </button>
      </div>;
    })}
    {!expanded && count > preview && <button className="public-more" aria-label={"Show more files for " + heading} onClick={() => setExpanded(true)}>
      Show more files
    </button>}
    {expanded && count > pageSize && <div className="public-pages">
      <span>{(start + 1).toLocaleString()}–{(start + rows.length).toLocaleString()} of {count.toLocaleString()}</span>
      <button disabled={!page} onClick={() => turn(page - 1)}>Previous</button>
      <button disabled={start + rows.length >= count} onClick={() => turn(page + 1)}>Next</button>
    </div>}
  </section>;
}
