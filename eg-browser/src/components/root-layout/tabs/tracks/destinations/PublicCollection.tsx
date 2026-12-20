import { useEffect, useRef, useState } from "react";
import { DataHubParser } from "wuepgg3-track";
import { ArrowTopRightOnSquareIcon, MagnifyingGlassIcon } from "@heroicons/react/20/solid";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { addTracks, selectCurrentSession, type BrowserSession } from "@/lib/redux/slices/browserSlice";
import { siteConfig } from "@/lib/siteConfig";
import type { CollectionRow } from "@/lib/collectionRows";
import {
  categories, categoriesFor, collectionSource, pageSize, projectsFor,
  type Category, type Filters, type Project, type Result,
} from "@/lib/collections";
import "./PublicCollection.css";

export const EncodeTracks = () => <Collection project="ENCODE" />;
export const FourDnTracks = () => <Collection project="4DN" />;

function Collection({ project }: { project: Project }) {
  useExpandedNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  if (!session || !projectsFor(session).includes(project)) {
    return <p className="p-4">No {project} collection for the current assembly.</p>;
  }
  return <Picker key={session.id + "/" + session.genomeId} project={project} session={session} />;
}

const empty: Filters = { query: "", assay: "", output: "", page: 0 };

function useCatalog(genome: string, category: Category, filters: Filters) {
  const [facets, setFacets] = useState<Extract<Result, { assays: string[] }>>();
  const [matches, setMatches] = useState<Extract<Result, { count: number }>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    const task = new Worker(new URL("../../../../../lib/collections.worker.ts", import.meta.url), { type: "module" });
    worker.current = task;
    task.onmessage = ({ data }: MessageEvent<Result>) => {
      if ("error" in data) setError(data.error);
      else if ("assays" in data) setFacets(data);
      else setMatches(data);
    };
    task.onerror = () => setError("The catalog reader could not start.");
    task.postMessage(collectionSource(genome, category, siteConfig.genomeCatalogUrl));
    return () => task.terminate();
  }, [genome, category, attempt]);
  useEffect(() => {
    worker.current?.postMessage(filters);
  }, [genome, category, attempt, filters]);
  return { facets, matches, error, reload: () => { setError(""); retry(attempt + 1); } };
}

function toTrack(row: CollectionRow) {
  const { accession, sample, assay, target, output, lab, experiment, replicate, dataset, url, type } = row;
  const specimen = sample.replace(/^(Homo sapiens|Mus musculus|Drosophila melanogaster|Caenorhabditis elegans) /, "");
  const shortSample = specimen.length > 24 ? specimen.slice(0, 23) + "…" : specimen;
  const label = [target || (dataset ? output : assay), shortSample].filter(Boolean).join(" · ");
  const metadata = {
    Accession: accession, Sample: sample, Assay: assay, Target: target, Output: output,
    Lab: lab, Experiment: experiment, Replicate: replicate, Dataset: dataset,
  };
  return {
    name: (label ? label + " · " : "") + accession, type, url,
    options: type === "bed" ? { unindexedBed: true } : {},
    metadata: Object.fromEntries(Object.entries(metadata).filter(([, value]) => value)),
  };
}

function Picker({ session, project }: { session: BrowserSession; project: Project }) {
  const dispatch = useAppDispatch();
  const genome = session.genomeId;
  const tabs = categoriesFor(project, genome);
  const [category, setCategory] = useState(tabs[0]);
  const [checked, setChecked] = useState(new Map<string, CollectionRow>());
  const [message, setMessage] = useState("");
  const present = new Set(session.tracks.filter(t => (t.metadata?.genome || genome) === genome).map(t => t.url));
  const pending = [...checked.values()].filter(row => !present.has(row.url));
  const encode = project === "ENCODE";

  function toggle(rows: CollectionRow[], on: boolean) {
    setMessage("");
    const next = new Map(checked);
    for (const row of rows) {
      if (on && !present.has(row.url)) next.set(row.url, row);
      else next.delete(row.url);
    }
    setChecked(next);
  }

  function add() {
    if (!pending.length) return;
    dispatch(addTracks(new DataHubParser().getTracksInHub(pending.map(toTrack), project, genome)));
    setMessage("Added " + pending.length + (pending.length === 1 ? " track" : " tracks"));
    setChecked(new Map());
  }

  return (
    <div className="eg-collection">
      <header>
        <strong>{encode ? "ENCODE" : "4D Nucleome"}</strong>
        <span>{genome}</span>
        <a href={encode ? "https://www.encodeproject.org/" : "https://data.4dnucleome.org/"}
          target="_blank" rel="noopener noreferrer">Project <ArrowTopRightOnSquareIcon /></a>
        <a href={"https://github.com/igvteam/igv-data/tree/main/data/" + (encode ? "encode" : "4dn")}
          target="_blank" rel="noopener noreferrer">IGV catalog <ArrowTopRightOnSquareIcon /></a>
      </header>
      {tabs.length > 1 && <div className="collection-tabs" role="group" aria-label="ENCODE categories">
        {tabs.map(tab => <button key={tab} aria-pressed={tab === category}
          onClick={() => setCategory(tab)}>{categories[tab]}</button>)}
      </div>}
      <Files key={category} {...{ genome, category, present, checked, toggle }} />
      <footer>
        <span role="status">{message || pending.length + " selected"}</span>
        {pending.length > 0 && <button onClick={() => setChecked(new Map())}>Clear selection</button>}
        <button className="collection-add" disabled={!pending.length} onClick={add}>
          {pending.length ? "Add " + pending.length + (pending.length === 1 ? " track" : " tracks") : "Add tracks"}
        </button>
      </footer>
    </div>
  );
}

function Files({ genome, category, present, checked, toggle }: {
  genome: string;
  category: Category;
  present: Set<string | undefined>;
  checked: Map<string, CollectionRow>;
  toggle: (rows: CollectionRow[], on: boolean) => void;
}) {
  const [filters, setFilters] = useState(empty);
  const { facets, matches, error, reload } = useCatalog(genome, category, filters);
  const list = useRef<HTMLDivElement>(null);
  const selectPage = useRef<HTMLInputElement>(null);
  const encode = category !== "4dn";
  const available = matches?.rows.filter(row => !present.has(row.url)) ?? [];
  const selected = available.filter(row => checked.has(row.url)).length;
  useEffect(() => {
    if (selectPage.current) selectPage.current.indeterminate = selected > 0 && selected < available.length;
  }, [selected, available.length]);
  function filter(change: Partial<Filters>) {
    setFilters({ ...filters, page: 0, ...change });
    list.current?.scrollTo(0, 0);
  }
  if (error) return <div className="collection-message" role="alert">
    Couldn’t load {categories[category]} for {genome}. {error} <button onClick={reload}>Try again</button>
  </div>;
  const start = (matches?.page ?? 0) * pageSize;
  const fileBase = encode ? "https://www.encodeproject.org/files/" : "https://data.4dnucleome.org/files-processed/";
  return <>
    <div className="collection-filters">
      <label>
        <MagnifyingGlassIcon />
        <input type="search" aria-label="Search files" value={filters.query}
          placeholder={encode ? "Sample, target, lab or accession" : "Sample, dataset, lab or accession"}
          onChange={e => filter({ query: e.target.value })} />
      </label>
      <select aria-label={encode ? "Assay" : "Enzyme"} value={filters.assay}
        onChange={e => filter({ assay: e.target.value })}>
        <option value="">{encode ? "All assays" : "All enzymes"}</option>
        {facets?.assays.map(name => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="Output" value={filters.output} onChange={e => filter({ output: e.target.value })}>
        <option value="">All outputs</option>
        {facets?.outputs.map(name => <option key={name}>{name}</option>)}
      </select>
    </div>
    {!matches ? <div role="status" className="collection-message">Loading {categories[category]} for {genome}…</div> :
      <>
        <div className="collection-pages">
          <span aria-live="polite">{matches.count === 1 ? "1 file" : <>{matches.count ? (start + 1).toLocaleString() + "–" +
            (start + matches.rows.length).toLocaleString() + " of " : ""}{matches.count.toLocaleString()} files</>}</span>
          {!!(filters.query || filters.assay || filters.output) && <button onClick={() => filter(empty)}>Reset filters</button>}
          <button disabled={!matches.page} onClick={() => filter({ page: matches.page - 1 })}>Previous</button>
          <button disabled={start + pageSize >= matches.count} onClick={() => filter({ page: matches.page + 1 })}>Next</button>
        </div>
        <div className="collection-list" ref={list}>
          {matches.count === 0 && <p className="collection-message">No matching files. Try a different search or reset the filters.</p>}
          {matches.count > 0 && <div className="collection-grid collection-head">
            <input type="checkbox" aria-label="Select this page" ref={selectPage} disabled={!available.length}
              checked={selected > 0 && selected === available.length} onChange={e => toggle(available, e.target.checked)} />
            <span>{encode ? "Biosample / target" : "Biosource / enzyme"}</span>
            <span>Output / replicate</span>
            <span>File / lab</span>
          </div>}
          {matches.rows.map(row => {
            const shown = present.has(row.url);
            return <div key={row.url} className="collection-grid collection-file">
              <label title={[row.dataset, row.experiment].filter(Boolean).join(" · ")}>
                <input type="checkbox" aria-label={row.accession} checked={shown || checked.has(row.url)}
                  disabled={shown} onChange={e => toggle([row], e.target.checked)} />
                <span><b>{row.sample || row.experiment || row.accession}</b>
                  <small>{[row.target, row.assay, !encode && row.experiment].filter(Boolean).join(" · ")}</small></span>
                <span>{row.output}<small>{row.replicate}</small></span>
              </label>
              <span><a href={fileBase + row.accession + "/"} target="_blank" rel="noopener noreferrer">
                {row.accession} <ArrowTopRightOnSquareIcon /></a>
                <small>{shown ? "Already displayed" : row.lab}</small></span>
            </div>;
          })}
        </div>
      </>}
  </>;
}
