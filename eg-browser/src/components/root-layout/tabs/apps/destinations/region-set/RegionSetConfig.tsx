import React, { useState, useEffect, useMemo } from "react";
import _ from "lodash";

// React-Table Imports
import { useTable, useFilters, useSortBy, Column } from "react-table";

// wuepgg3-track Imports
import {
  Genome,
  Feature,
  FlankingStrategy,
  RegionSet,
  ChromosomeInterval,
  resolveRegionList,
  type SearchTab,
} from "wuepgg3-track";

// Local Component
import FlankingStratConfig from "./FlankingStratConfig";
import Button from "@/components/ui/button/Button";
import { PlusIcon } from "@heroicons/react/24/outline";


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
          <a href="https://epgg.github.io/tracks/searchable-refbed#remote"
            target="_blank" rel="noopener noreferrer">add a searchable refBed track</a>.
        </p>
      )}
      <label className="eg-app-field">
        {tab ? "Gene names or coordinates" : "Coordinates"}
        <span className="eg-panel-note font-normal">
          {tab?.source ? "Enter one exact symbol, indexed ID or range per line."
            : tab ? "Enter one exact gene name or range per line."
            : "Enter one range per line, for example chr1:345-678."}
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

const RegionSetConfig: React.FC<RegionSetConfigProps> = ({
  set: propSet,
  onSetConfigured,
  onClose,
  genome,
  tabs,
}) => {

  const [regionSet, setRegionSet] = useState<RegionSet | null>(propSet ?? null);

  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionLocus, setNewRegionLocus] = useState("");
  const [newRegionError, setNewRegionError] = useState<Error | null>(null);
  const [regionList, setRegionList] = useState(() =>
    tabs.length && ["hg19", "hg38"].includes(genome.getName()) ? DEFAULT_LIST : "");
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [originalSet, setOriginalSet] = useState<RegionSet | null>(null);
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
    const entries = (regionSet ? bulkList : regionList)
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean);
    if (loading || !entries.length) return;

    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setListError("");
    try {
      const features = await resolveRegionList(entries, genome, tab, request.signal);
      if (request.signal.aborted) return;

      if (regionSet) {
        // Validate every row before committing any additions.
        let updated = regionSet;
        for (const feature of features) updated = updated.cloneAndAddFeature(feature);
        setRegionSet(updated);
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

  const changeSetName = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (regionSet) {
      setRegionSet(regionSet.cloneAndSet("name", event.target.value));
    }
  };

  const changeSetStrategy = (newStrat: FlankingStrategy) => {
    if (regionSet) {
      setRegionSet(regionSet.cloneAndSet("flankingStrategy", newStrat));
    }
  };

  const handleFlipChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!regionSet) return;
    const set = originalSet ? originalSet : regionSet;
    const setOnMinus = set.features.filter((f) => f.getIsReverseStrand());

    if (setOnMinus.length === 0) return;

    if (event.target.checked) {
      const originalSetClone = _.cloneDeep(regionSet);
      const newSet = regionSet.cloneAndAllPlusStrand();
      setOriginalSet(originalSetClone);
      setRegionSet(newSet);
    } else {
      const originalSetClone = _.cloneDeep(originalSet);
      setOriginalSet(originalSetClone);
    }
  };

  const addRegion = () => {
    let newSet;
    try {
      const locus = ChromosomeInterval.parse(newRegionLocus);
      if (!locus) {
        throw new RangeError("Could not parse locus");
      }
      newSet = regionSet!.cloneAndAddFeature(new Feature(newRegionName, locus));
    } catch (error: any) {
      setNewRegionError(error);
    }
    if (newSet) {
      setRegionSet(newSet);
      setNewRegionName("");
      setNewRegionLocus("");
      setNewRegionError(null);
    }
  };

  const deleteRegion = (index: number) => {
    if (regionSet) {
      setRegionSet(regionSet.cloneAndDeleteFeature(index));
    }
  };

  const data = useMemo(() => regionSet?.features || [], [regionSet]);

  const flankedFeatures = useMemo(
    () => (regionSet ? regionSet.makeFlankedFeatures() : []),
    [regionSet],
  );

  const columns = useMemo<Column<Feature>[]>(
    () => [
      {
        Header: "Name",
        accessor: (feature: Feature) => feature.getName(),
        id: "name",
      },
      {
        Header: "Locus",
        accessor: (feature: Feature) => displayPosition(feature.getLocus()),
        id: "locus",
      },
      {
        Header: "Strand",
        accessor: (feature: Feature) => feature.getStrand(),
        id: "strand",
      },
      {
        Header: "Coordinates to view",
        Cell: ({ row }) =>
          flankedFeatures[row.index]
            ? displayPosition(flankedFeatures[row.index]!.getLocus())
            : "(invalid)",
        id: "adjustedLocus",
      },
      {
        Header: "Delete",
        Cell: ({ row }) => (
          <button
            className="eg-app-delete cursor-pointer"
            onClick={() => deleteRegion(row.index)}
          >
            Delete
          </button>
        ),
        id: "deleteLocus",
      },
    ],
    [flankedFeatures],
  );

  const tableInstance = useTable({ columns, data }, useFilters, useSortBy);

  const { getTableProps, getTableBodyProps, headerGroups, rows, prepareRow } =
    tableInstance;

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
                value={regionSet.name}
                onChange={changeSetName}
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
                  onChange={(event) => setNewRegionName(event.target.value)}
                />
              </label>
              <label className="eg-app-field">
                Locus
                <input
                  type="text"
                  placeholder="chr1:345-678"
                  value={newRegionLocus}
                  onChange={(event) => setNewRegionLocus(event.target.value)}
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
            {newRegionError && <span role="alert">{newRegionError.message}</span>}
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
          <div className="eg-set-table">
            <table {...getTableProps()}>
              <thead>
                {headerGroups.map((headerGroup) => (
                  <tr
                    key={headerGroup.getHeaderGroupProps().key}
                    {...headerGroup.getHeaderGroupProps()}
                  >
                    {headerGroup.headers.map((column) => (
                      <th
                        {...column.getHeaderProps(
                          column.getSortByToggleProps(),
                        )}
                        className="text-left cursor-pointer select-none"
                      >
                        {column.render("Header")}
                        <span className="ml-1">
                          {column.isSorted
                            ? column.isSortedDesc
                              ? "↓"
                              : "↑"
                            : ""}
                        </span>
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody {...getTableBodyProps()}>
                {rows.map((row) => {
                  prepareRow(row);
                  return (
                    <tr {...row.getRowProps()}>
                      {row.cells.map((cell) => (
                        <td {...cell.getCellProps()}>
                          {cell.render("Cell")}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <FlankingStratConfig
            strategy={regionSet.flankingStrategy}
            onNewStrategy={changeSetStrategy}
          />

          <div className="eg-panel-section">
            <label className="eg-set-checkbox">
              <input type="checkbox" name="flip" id="flip" onChange={handleFlipChange} />
              No flip for regions on the negative strand
            </label>
            <div className="eg-app-row">
              <Button
                disabled={!regionSet.features.length}
                onClick={() => {
                  onSetConfigured?.(regionSet);
                  onClose?.();
                }}
              >
                Save changes
              </Button>
              <Button
                outlined
                onClick={() => {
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
