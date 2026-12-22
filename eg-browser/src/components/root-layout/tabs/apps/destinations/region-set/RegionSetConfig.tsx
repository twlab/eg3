import React, { useState, useEffect, useMemo } from "react";

// React-Table Imports
import { useTable, useSortBy, type Column } from "react-table";

// wuepgg3-track Imports
import {
  Genome,
  Feature,
  FlankingStrategy,
  RegionSet,
  type ChromosomeInterval,
  parseRegionLocus,
  regionListLines,
  resolveRegionList,
  type SearchTab,
} from "wuepgg3-track";

// Local Component
import FlankingStratConfig from "./FlankingStratConfig";
import Button from "@/components/ui/button/Button";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@heroicons/react/24/outline";


const DEFAULT_LIST = `CYP4A22
chr10:96796528-96829254
CYP2A6
CYP3A4
chr1:47223509-47276522
CYP1A2
`;

interface RegionSetConfigProps {
  set?: RegionSet;
  onSetConfigured?: (newSet: RegionSet) => void;
  onClose?: () => void;
  genome: Genome;
  tabs: SearchTab[];
}

function displayPosition({ chr, start, end }: ChromosomeInterval) {
  return chr + ":" + (start + 1) + "-" + end;
}

function RegionListForm({
  tabs, selected, onSelect, onStop,
  value, onChange, onSubmit, loading, error, onCancel,
}: {
  tabs: SearchTab[];
  selected: number;
  onSelect: (index: number) => void;
  onStop: () => void;
  value: string;
  onChange: (value: string) => void;
  onSubmit: React.FormEventHandler<HTMLFormElement>;
  loading: boolean;
  error: string;
  onCancel?: () => void;
}) {
  const errorId = React.useId();
  const tab = tabs[selected];
  return (
    <form onSubmit={onSubmit} className="eg-panel-section">
      {tabs.length ? (
        <label className="eg-app-field">
          Gene source
          <select value={selected} onChange={e => onSelect(Number(e.target.value))} disabled={loading}>
            {!tab && <option disabled value={-1}>Choose a gene source</option>}
            {tabs.map(({ label }, i) => <option value={i} key={i}>{label}</option>)}
          </select>
        </label>
      ) : (
        <p className="eg-panel-note">
          Gene search is unavailable for this genome. You can enter coordinates or{" "}
          <a href="https://epgg.github.io/tracks/searchable-refbed#builder"
            target="_blank" rel="noopener noreferrer">build a searchable refBed track</a>.
        </p>
      )}
      <label className="eg-app-field">
        {tab ? "Gene names or coordinates" : "Coordinates"}
        <span className="eg-panel-note font-normal">
          {tab?.source ? "Enter one symbol, indexed ID, range or BED row per line."
            : tab ? "Enter one exact gene name, range or BED row per line."
            : "Enter one range or BED row per line."}
        </span>
        <textarea
          value={value}
          readOnly={loading}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => onChange(e.target.value)}
          rows={onCancel ? 6 : 8}
          placeholder={tab ? "CYP4A22\nchr10:96796528-96829254\nBRCA1" : "chr1:345-678"}
        />
      </label>
      <p className="eg-panel-note">
        Use 1-based ranges such as <code>chr1:101-200</code> or 0-based BED rows. BED column 6 sets the strand.
      </p>
      {error && <span id={errorId} role="alert">{error}</span>}
      <div className="eg-app-row">
        <Button type="submit" disabled={loading || !value.trim()}>Add</Button>
        <Button type="button" outlined disabled={loading} onClick={() => onChange("")}>Clear</Button>
        {onCancel && <Button type="button" outlined disabled={loading} onClick={onCancel}>Cancel</Button>}
        {loading && <>
          <Button type="button" outlined onClick={onStop}>Stop</Button>
          <span role="status">Loading regions…</span>
        </>}
      </div>
    </form>
  );
}

const PAGE_SIZE = 50;
const columns: Column<Feature>[] = [
  { Header: "Name", id: "name", accessor: feature => feature.getName() },
  { Header: "Locus", id: "locus", accessor: feature => displayPosition(feature.getLocus()) },
  { Header: "Strand", id: "strand", accessor: feature => feature.getStrand() || "+" },
];

// Keep the full, unsorted input as the table's data. Sorting, filtering and
// paging only change which original indices are shown, never the saved order.
const RegionTable = React.memo(function RegionTable({ features, flanked, onDelete }: {
  features: Feature[];
  flanked: (Feature | null)[];
  onDelete: (index: number) => void;
}) {
  const options = { columns, data: features, autoResetSortBy: false };
  const { headers, rows } = useTable<Feature>(options, useSortBy);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const scroll = React.useRef<HTMLDivElement>(null);
  const terms = useMemo(() => features.map(feature =>
    (feature.getName() + "\n" + feature.getLocus().chr).toLowerCase()), [features]);
  const query = filter.trim().toLowerCase();
  const matches = useMemo(() => query
    ? rows.filter(row => terms[row.index].includes(query)) : rows, [rows, terms, query]);
  const last = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  const current = Math.min(page, last);
  const start = current * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, matches.length);
  const showPages = features.length > PAGE_SIZE || !!filter;

  // Deleting the final row on a page should move back to a populated page.
  useEffect(() => {
    if (page !== current) setPage(current);
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [current, page, query]);

  return <>
    {showPages && <div className="eg-set-pages">
      <input type="search" aria-label="Filter by name or chromosome" placeholder="Filter by name or chromosome"
        value={filter} onChange={event => { setFilter(event.target.value); setPage(0); }} />
      <span role="status">
        {matches.length
          ? <>{start + 1}–{end} of {matches.length}{query ? (matches.length === 1 ? " match" : " matches") : ""}</>
          : "No matching regions"}
      </span>
      <div className="eg-app-row" role="group" aria-label="Region pages">
        <button type="button" className="eg-app-icon" aria-label="Previous page" title="Previous page"
          disabled={!current} onClick={() => setPage(current - 1)}>
          <ChevronLeftIcon className="size-4" />
        </button>
        <span>{current + 1} / {last + 1}</span>
        <button type="button" className="eg-app-icon" aria-label="Next page" title="Next page"
          disabled={current === last} onClick={() => setPage(current + 1)}>
          <ChevronRightIcon className="size-4" />
        </button>
      </div>
      {(query || headers.some(column => column.isSorted)) &&
        <p>Saving keeps all {features.length} regions in their original order.</p>}
    </div>}
    <div className="eg-set-table" ref={scroll}>
      <table>
        <thead>
          <tr>
            {headers.map(column => (
              <th key={column.id} scope="col"
                aria-sort={column.isSorted ? (column.isSortedDesc ? "descending" : "ascending") : undefined}>
                <button type="button" onClick={event => {
                  setPage(0);
                  if (scroll.current) scroll.current.scrollTop = 0;
                  column.toggleSortBy(undefined, event.shiftKey);
                }}>
                  {column.render("Header")}
                  {column.isSorted && <span aria-hidden="true">{column.isSortedDesc ? " ↓" : " ↑"}</span>}
                </button>
              </th>
            ))}
            <th scope="col">Coordinates to view</th>
            <th scope="col">Delete</th>
          </tr>
        </thead>
        <tbody>
          {matches.slice(start, end).map(({ index, values }) => {
            const windowFeature = flanked[index];
            return <tr key={index}>
              <td>{values.name}</td>
              <td>{values.locus}</td>
              <td>{values.strand}</td>
              <td>{windowFeature ? displayPosition(windowFeature.getLocus())
                : <span className="eg-set-invalid">Invalid window</span>}</td>
              <td>
                <button type="button" className="eg-app-delete cursor-pointer"
                  onClick={() => onDelete(index)}>Delete</button>
              </td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </>;
});

const RegionSetConfig: React.FC<RegionSetConfigProps> = ({
  set: propSet,
  onSetConfigured,
  onClose,
  genome,
  tabs,
}) => {

  const [regionSet, setRegionSet] = useState<RegionSet | null>(propSet ?? null);

  const [draftName, setDraftName] = useState(propSet?.name ?? "New set");
  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionLocus, setNewRegionLocus] = useState("");
  const [newRegionError, setNewRegionError] = useState("");
  const [regionList, setRegionList] = useState(() =>
    tabs.length && ["hg19", "hg38"].includes(genome.getName()) ? DEFAULT_LIST : "");
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [bulkList, setBulkList] = useState("");

  // Track order can change while a panel is pinned. Never reroute an
  // existing list to the service if its chosen file disappears.
  const [choice, setChoice] = useState(() => tabs.length ? JSON.stringify(tabs[0].source ?? null) : "");
  const selected = tabs.findIndex(tab => JSON.stringify(tab.source ?? null) === choice);
  const tab = tabs[selected];
  const pending = React.useRef<AbortController | null>(null);
  const stop = () => {
    pending.current?.abort();
    pending.current = null;
    setLoading(false);
  };
  useEffect(() => {
    setLoading(false);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [choice, selected]);

  const sourceProps = {
    tabs, selected, onStop: stop,
    onSelect(index: number) {
      setChoice(JSON.stringify(tabs[index].source ?? null));
      setListError("");
    },
  };

  const handleAddList = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    const entries = regionListLines(regionSet ? bulkList : regionList);
    if (!entries.length) {
      setListError("Add at least one region below the header or comments.");
      return;
    }

    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setListError("");
    try {
      const features = await resolveRegionList(entries, genome, tab, request.signal);
      if (request.signal.aborted) return;

      if (regionSet) {
        setRegionSet(regionSet.cloneAndAddFeatures(features));
        setBulkList("");
        setShowBulkAdd(false);
      } else {
        setRegionSet(new RegionSet(
          "New set", features, genome, new FlankingStrategy(), genome.getName(),
        ));
      }
    } catch (error) {
      if (request.signal.aborted) return;
      setListError(error instanceof RangeError
        ? error.message
        : "Could not load locations from " + (tab?.label ?? genome.getName()) + ". Check the source and try again.");
    } finally {
      if (pending.current === request) stop();
    }
  };

  const changeSetStrategy = (newStrat: FlankingStrategy) => {
    if (regionSet) {
      setRegionSet(regionSet.cloneAndSet("flankingStrategy", newStrat));
    }
  };

  const addRegion = () => {
    if (!regionSet) return;
    try {
      const parsed = parseRegionLocus(newRegionLocus, genome);
      const name = newRegionName.trim();
      setRegionSet(regionSet.cloneAndAddFeature(name ? new Feature(name, parsed.locus, parsed.strand) : parsed));
      setNewRegionName("");
      setNewRegionLocus("");
      setNewRegionError("");
    } catch (error) {
      setNewRegionError(error instanceof RangeError ? error.message : "Check the name and locus.");
    }
  };

  const deleteRegion = React.useCallback((index: number) => {
    setRegionSet(current => current?.cloneAndDeleteFeature(index) ?? null);
  }, []);

  // Validate the complete set even when a row is off-screen or filtered out.
  const flankedFeatures = useMemo(() => regionSet?.makeFlankedFeatures() ?? [], [regionSet]);
  const validationError = useMemo(() => regionSet?.getValidationError(flankedFeatures), [regionSet, flankedFeatures]);

  return (
    <>
      {!regionSet && (
        <RegionListForm
          {...sourceProps}
          value={regionList}
          onChange={value => { setListError(""); setRegionList(value); }}
          onSubmit={handleAddList}
          loading={loading}
          error={listError}
        />
      )}

      {regionSet && (
        <>
          <fieldset disabled={loading} className="contents">
          <div className="eg-panel-section">
            <label className="eg-app-field">
              Set name
              <input
                type="text"
                placeholder="Set name"
                value={draftName}
                onChange={event => setDraftName(event.target.value)}
              />
            </label>
          </div>
          <div className="eg-panel-section">
            <h4 className="eg-panel-heading">Add or remove regions</h4>
            <div className="eg-app-row">
              <label className="eg-app-field">
                Name
                <input
                  type="text"
                  placeholder="e.g. BRCA1"
                  value={newRegionName}
                  onChange={event => { setNewRegionName(event.target.value); setNewRegionError(""); }}
                />
              </label>
              <label className="eg-app-field">
                Locus
                <input
                  type="text"
                  placeholder="chr1:345-678"
                  value={newRegionLocus}
                  onChange={event => { setNewRegionLocus(event.target.value); setNewRegionError(""); }}
                />
              </label>
              <Button outlined onClick={addRegion} leftIcon={<PlusIcon className="size-4" />}>
                Add
              </Button>
              <Button outlined disabled={loading} onClick={() => {
                setListError("");
                setShowBulkAdd(v => !v);
              }}>
                Add Multiple
              </Button>
            </div>
            {newRegionError && <span role="alert">{newRegionError}</span>}
          </div>
          </fieldset>
          {showBulkAdd && (
            <RegionListForm
              {...sourceProps}
              value={bulkList}
              onChange={value => { setListError(""); setBulkList(value); }}
              onSubmit={handleAddList}
              loading={loading}
              error={listError}
              onCancel={() => setShowBulkAdd(false)}
            />
          )}

          <fieldset disabled={loading} className="contents">
          <RegionTable features={regionSet.features} flanked={flankedFeatures} onDelete={deleteRegion} />

          <FlankingStratConfig
            strategy={regionSet.flankingStrategy}
            onNewStrategy={changeSetStrategy}
          />

          <div className="eg-panel-section">
            <label className="eg-set-checkbox">
              <input type="checkbox" name="flip" id="flip" checked={regionSet.noFlip}
                onChange={event => setRegionSet(regionSet.cloneAndSet("noFlip", event.target.checked))} />
              No flip for regions on the negative strand
            </label>
            <p className="eg-panel-note">Only the display direction changes. Flanks and Gene Plot follow the original strand.</p>
            {validationError && <div role="alert">{validationError}</div>}
            <div className="eg-app-row">
              <Button
                disabled={!!validationError}
                onClick={() => {
                  onSetConfigured?.(regionSet.cloneAndSet("name", draftName));
                  onClose?.();
                }}
              >
                Save changes
              </Button>
              <Button
                outlined
                onClick={() => {
                  setDraftName(propSet?.name ?? "New set");
                  setRegionSet(propSet ?? null);
                  onClose?.();
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
          </fieldset>
        </>
      )}
    </>
  );
};

export default RegionSetConfig;
