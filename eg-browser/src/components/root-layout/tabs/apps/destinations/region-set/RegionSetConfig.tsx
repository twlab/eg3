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
  getSymbolRegions,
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
}

function RegionListForm({
  value, onChange, onSubmit, loading, error, onCancel,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: React.FormEventHandler<HTMLFormElement>;
  loading: boolean;
  error: string;
  onCancel?: () => void;
}) {
  const errorId = React.useId();
  return (
    <form onSubmit={onSubmit} className="eg-panel-section">
      <label className="eg-app-field">
        Gene names or coordinates
        <span className="eg-panel-note font-normal">
          Enter one per line, for example CYP4A22 or chr1:345-678.
        </span>
        <textarea
          value={value}
          readOnly={loading}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => onChange(e.target.value)}
          rows={onCancel ? 6 : 8}
          placeholder={`CYP4A22\nchr10:96796528-96829254\nBRCA1`}
        />
      </label>
      {error && <span id={errorId} role="alert">{error}</span>}
      <div className="eg-app-row">
        <Button type="submit" disabled={loading || !value.trim()}>Add</Button>
        <Button type="button" outlined disabled={loading} onClick={() => onChange("")}>Clear</Button>
        {onCancel && <Button type="button" outlined disabled={loading} onClick={onCancel}>Cancel</Button>}
        {loading && <span role="status">Loading regions…</span>}
      </div>
    </form>
  );
}

const RegionSetConfig: React.FC<RegionSetConfigProps> = ({
  set: propSet,
  onSetConfigured,
  onClose,
  genome,
}) => {

  const [regionSet, setRegionSet] = useState<RegionSet | null>(null);

  const [newRegionName, setNewRegionName] = useState("");
  const [newRegionLocus, setNewRegionLocus] = useState("");
  const [newRegionError, setNewRegionError] = useState<Error | null>(null);
  const [regionList, setRegionList] = useState(DEFAULT_LIST);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [originalSet, setOriginalSet] = useState<RegionSet | null>(null);
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [bulkList, setBulkList] = useState("");

  useEffect(() => {
    setRegionSet(propSet ?? null);
  }, [propSet]);

  const handleAddList = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const entries = (regionSet ? bulkList : regionList)
      .split("\n")
      .map(line => line.trim())
      .filter(Boolean);
    if (loading || !entries.length) return;

    setLoading(true);
    setListError("");
    try {
      const features = await Promise.all(entries.map(async entry => {
        let locus: ChromosomeInterval | undefined;
        try {
          locus = ChromosomeInterval.parse(entry);
        } catch {
          // A gene name is also a valid entry.
        }
        if (locus) {
          if (!genome.intersectInterval(locus)) {
            throw new RangeError(`“${entry}” is outside ${genome.getName()}.`);
          }
          return new Feature(entry.replace(/[:-]/g, " "), locus, "+");
        }

        const genes = await getSymbolRegions(genome.getName(), entry);
        if (!Array.isArray(genes)) throw new Error("Gene lookup failed");
        const gene = genes.find(hit => hit.name.toLowerCase() === entry.toLowerCase());
        if (!gene) {
          throw new RangeError(`Could not find “${entry}” in ${genome.getName()}. Check the gene name or coordinates.`);
        }
        return new Feature(
          gene.name,
          new ChromosomeInterval(gene.chrom, gene.txStart, gene.txEnd),
          gene.strand,
        );
      }));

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
      setListError(error instanceof RangeError
        ? error.message
        : "Could not load gene locations. Check your connection and try again.");
    } finally {
      setLoading(false);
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
        accessor: (feature: Feature) => feature.getLocus().toString(),
        id: "locus",
      },
      {
        Header: "Strand",
        accessor: (feature: Feature) =>
          feature.getIsForwardStrand() ? "+" : "-",
        id: "strand",
      },
      {
        Header: "Coordinates to view",
        Cell: ({ row }) =>
          flankedFeatures[row.index]
            ? flankedFeatures[row.index]!.getLocus().toString()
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
          value={regionList}
          onChange={value => { setListError(""); setRegionList(value); }}
          onSubmit={handleAddList}
          loading={loading}
          error={listError}
        />
      )}

      {regionSet && (
        <>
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

          {showBulkAdd && (
            <RegionListForm
              value={bulkList}
              onChange={value => { setListError(""); setBulkList(value); }}
              onSubmit={handleAddList}
              loading={loading}
              error={listError}
              onCancel={() => setShowBulkAdd(false)}
            />
          )}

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
        </>
      )}
    </>
  );
};

export default RegionSetConfig;
