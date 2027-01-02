import { assemblyButton } from "./assemblyButton";
import { useEffect, useMemo, useState } from "react";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { searchGenArk, type GenArkEntry } from "wuepgg3-track/src/genome-hub/genarkDirectory";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import useDebounce from "@/lib/hooks/useDebounce";
import "./genark.css";

interface Props {
  source: NonNullable<SiteCatalog["genArk"]>;
  query: string;
  opening?: string;
  failed?: string;
  onPick: (entry: GenArkEntry) => void;
}

const pageSize = 8;
const number = (n: number) => n.toLocaleString("en-US");

export default function GenArkResults({ source, query, opening, failed, onPick }: Props) {
  const [directory, setDirectory] = useState<ReadonlyMap<string, GenArkEntry>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [clade, setClade] = useState("");
  const [start, setStart] = useState(0);

  useEffect(() => {
    let active = true;
    setError(false);
    void source.directory().then(
      data => { if (active) setDirectory(data); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [source, attempt]);

  const clades = useMemo(() => {
    const values = new Set<string>();
    directory?.forEach(entry => values.add(entry.clade));
    return [...values].sort();
  }, [directory]);
  // Defer the large directory scan, but retire stale choices immediately.
  const settledQuery = useDebounce(query, 300);
  const pending = query !== settledQuery;
  const matches = useMemo(() => directory && !pending ? searchGenArk(directory, settledQuery, clade) : [],
    [directory, settledQuery, clade, pending]);
  useEffect(() => { setStart(0); }, [query, clade]);

  if (error) return (
    <div role="alert" className="genark-status">
      Couldn’t load the UCSC GenArk directory. You can still browse site collections.{" "}
      <button onClick={() => setAttempt(attempt + 1)}>Retry</button>
    </div>
  );
  if (!directory) return <p role="status" className="genark-status">Loading the UCSC GenArk directory…</p>;

  const end = Math.min(start + pageSize, matches.length);
  return (
    <section className="genark-results" aria-label="UCSC GenArk results">
      <div className="genark-toolbar">
        <select aria-label="Filter by group" value={clade} onChange={e => setClade(e.target.value)}>
          <option value="">All groups</option>
          {clades.map(name => (
            <option key={name} value={name}>{name[0].toUpperCase() + name.slice(1)}</option>
          ))}
        </select>
        <span role="status">
          {pending ? "Searching…" : <>
            {matches.length ? number(start + 1) + "–" + number(end) + " of " : ""}
            {number(matches.length)} {matches.length === 1 ? "assembly" : "assemblies"}
          </>}
        </span>
        {matches.length > pageSize && (
          <div className="genark-paging">
            <button disabled={!start} onClick={() => setStart(start - pageSize)}>Previous</button>
            <button disabled={end >= matches.length} onClick={() => setStart(end)}>Next</button>
          </div>
        )}
      </div>
      {!pending && !matches.length && <p className="genark-status">Try another species, assembly name or accession, or change the group.</p>}
      {matches.slice(start, end).map(entry => (
        <div key={entry.id} className="genark-result">
          <button className="genark-choice" {...assemblyButton(opening === entry.id, () => onPick(entry))}>
            <span>
              <strong>{entry.name}</strong>
              {entry.legacy && <span className="genark-legacy" title="Superseded assembly">Legacy</span>}
              <span className="genark-details"><i>{entry.scientificName}</i> · {entry.clade}</span>
            </span>
            <span>
              <span className="genark-accession">{opening === entry.id ? "Opening…" : entry.id}</span>
              <span className="genark-details">{entry.assembly}</span>
            </span>
            <ChevronRightIcon className="w-4 h-4 shrink-0" />
          </button>
          {failed === entry.id && (
            <div role="alert" className="genark-status">
              Couldn’t open {entry.id}. Its assembly files may be unavailable or incompatible.{" "}
              <button {...assemblyButton(opening === entry.id, () => onPick(entry))}>
                {opening === entry.id ? "Retrying…" : "Retry"}
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
