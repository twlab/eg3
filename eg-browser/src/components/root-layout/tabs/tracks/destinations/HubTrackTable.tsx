import React, { useMemo, useState, useEffect, useCallback } from "react";
import { useTable, usePagination, useFilters, type Column, type Cell, type Row, type HeaderGroup } from "react-table";
import Fuse from "fuse.js";
import _ from "lodash";
import TrackSearchBox from "./TrackSearchBox";
import { TrackModel } from "wuepgg3-track";
import "./HubTrackTable.css";

const UNUSED_META_KEY = "notused";

interface Props {
  tracks: TrackModel[];
  onTracksAdded?: (tracks: TrackModel[]) => void;
  addedTrackSets: Set<string>;
  rowHeader?: string;
  columnHeader?: string;
  width?: number;
  height?: number;
}

const HubTrackTable: React.FC<Props> = ({
  tracks,
  onTracksAdded = () => { },
  addedTrackSets,
  rowHeader = UNUSED_META_KEY,
  columnHeader = UNUSED_META_KEY,

}) => {
  const [filteredTracks, setFilteredTracks] = useState(tracks);
  const [searchText, setSearchText] = useState("");
  const [fuse, setFuse] = useState<Fuse<TrackModel> | null>(null);

  useEffect(() => {
    const metaKeys = tracks.map((tk) => Object.keys(tk.metadata));
    const uniqKeys = _.uniq(_.flatten(metaKeys));
    const keys = [
      "label",
      ...uniqKeys.filter((k) => k !== "Track type").map((k) => `metadata.${k}`),
    ];
    const fuseOptions: any = {
      shouldSort: true,
      threshold: 0.4,
      location: 3,
      distance: 100,
      maxPatternLength: 32,
      minMatchCharLength: 2,
      keys,
    };
    const fuseInstance = new Fuse(tracks, fuseOptions);
    setFuse(fuseInstance);
    setFilteredTracks(tracks);
  }, []);

  const handleSearchChange = useCallback(
    _.debounce((value: string) => {
      if (value.length > 0 && fuse) {
        const result = fuse.search(value);
        setFilteredTracks(result.map((res) => res.item));
      } else {
        setFilteredTracks(tracks);
      }
    }, 250),
    [fuse, tracks],
  );

  const handleSearchChangeRequest = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const search = event.target.value;
    setSearchText(search);
    handleSearchChange(search.trim());
  };

  const getAddTrackCell = useCallback(
    ({ original: track }: { original: TrackModel }) => {
      if (addedTrackSets.has(track.url) || addedTrackSets.has(track.name)) {
        return <span className="eg-panel-note">Added</span>;
      }
      return (
        <button type="button" className="eg-panel-link" aria-label={`Add ${track.label || track.name}`}
          onClick={() => onTracksAdded([track])}>
          + Add
        </button>
      );
    },
    [addedTrackSets, onTracksAdded],
  );

  const columns: Column<TrackModel>[] = useMemo(() => {

    const baseColumns: Column<TrackModel>[] = [
      {
        Header: "Genome",
        accessor: (data: TrackModel) => data.getMetadata("genome") ?? "",
        width: 100,
      },
      {
        Header: "Name",
        accessor: "name",
      },
      { Header: "Data hub", accessor: "datahub" },
      { Header: "Format", accessor: "type", width: 100 },
      {
        Header: "Add",
        Cell: ({ row }: any) => getAddTrackCell(row),
        width: 50,
        disableFilters: true,
      },
    ];

    if (rowHeader !== UNUSED_META_KEY && rowHeader !== "genome") {
      baseColumns.splice(3, 0, {
        Header: rowHeader,
        accessor: (data: TrackModel) =>
          data.getMetadataAsArray(rowHeader)?.join(" > ") ?? "",
        Filter: ({ column: { setFilter } }) => (
          <TrackSearchBox
            tracks={filteredTracks}
            metadataPropToSearch={rowHeader}
            onChange={setFilter}
          />
        ),
        headerStyle: { flex: "100 0 auto", overflow: "visible" },
      });
    }

    if (columnHeader !== UNUSED_META_KEY && columnHeader !== "genome") {
      baseColumns.splice(4, 0, {
        Header: columnHeader,
        accessor: (data: TrackModel) =>
          data.getMetadataAsArray(columnHeader)?.join(" > ") ?? "",
        Filter: ({ column: { setFilter } }) => (
          <TrackSearchBox
            tracks={filteredTracks}
            metadataPropToSearch={columnHeader}
            onChange={setFilter}
          />
        ),
        headerStyle: { flex: "100 0 auto", overflow: "visible" },
      });
    }

    // A hub may omit genome metadata on every row.
    return tracks.some(track => track.getMetadata("genome")) ? baseColumns : baseColumns.slice(1);
  }, [tracks, filteredTracks, getAddTrackCell, rowHeader, columnHeader]);

  const {
    getTableProps,
    getTableBodyProps,
    headerGroups,
    page,
    prepareRow,
    canPreviousPage,
    canNextPage,
    pageCount,
    gotoPage,
    nextPage,
    previousPage,
    setPageSize,
    state: { pageIndex, pageSize },
  } = useTable(
    {
      columns,
      data: filteredTracks,
      initialState: { pageSize: 10 },
    },
    useFilters,
    usePagination,
  );

  // Preserve the existing limit, but explain it instead of ignoring the click.
  const available = page.map((row: Row<TrackModel>) => row.original).filter((track: TrackModel) =>
    !addedTrackSets.has(track.url) && !addedTrackSets.has(track.name)
  );
  const pagination = (
    <div className="hub-page">
      <div className="hub-page-links">
        <button aria-label="First page" disabled={!canPreviousPage} onClick={() => gotoPage(0)}>«</button>
        <button aria-label="Previous page" disabled={!canPreviousPage} onClick={previousPage}>‹</button>
        <button aria-label="Next page" disabled={!canNextPage} onClick={nextPage}>›</button>
        <button aria-label="Last page" disabled={!canNextPage} onClick={() => gotoPage(pageCount - 1)}>»</button>
      </div>
      <label>
        Page
        <input key={pageIndex} type="number" min={1} max={pageCount || 1}
          defaultValue={pageIndex + 1} disabled={!pageCount}
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={e => {
            const input = e.currentTarget;
            if (input.value && input.validity.valid) gotoPage(Number(input.value) - 1);
            else input.value = String(pageIndex + 1);
          }} />
        of {pageCount || 1}
      </label>
      <select aria-label="Tracks per page" value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>
        {[10, 20, 30, 40, 50].map(size => <option key={size} value={size}>{size} per page</option>)}
      </select>
    </div>
  );

  return (
    <>
      <div className="hub-filters">
        <input type="search" aria-label="Search track labels and metadata"
          placeholder="Search track labels and metadata" value={searchText} onChange={handleSearchChangeRequest} />
        <button type="button" className="eg-action" disabled={!available.length || page.length > 30}
          onClick={() => onTracksAdded(available)}>Add all in page</button>
      </div>
      {page.length > 30 && <p className="eg-panel-note">Choose 30 tracks per page or fewer to add the whole page.</p>}
      {pagination}
      <div className="hub-table-scroll">
        <table {...getTableProps()}>
          <thead>
            {headerGroups.map((headerGroup: HeaderGroup<TrackModel>) => (
              <tr {...headerGroup.getHeaderGroupProps()} key={headerGroup.getHeaderGroupProps().key}>
                {headerGroup.headers.map((column: HeaderGroup<TrackModel>) => (
                  <th {...column.getHeaderProps()} key={column.id}>{column.render("Header")}</th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody {...getTableBodyProps()}>
            {page.map((row: Row<TrackModel>) => {
              prepareRow(row);
              return (
                <tr {...row.getRowProps()} key={row.id}>
                  {row.cells.map((cell: Cell<TrackModel>) => (
                    <td {...cell.getCellProps()} key={cell.column.id} data-label={cell.column.Header}>
                      {cell.render("Cell")}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!page.length && <p className="eg-panel-note" role="status">No matching tracks.</p>}
      {page.length >= 10 && pagination}
    </>
  );
};

export default HubTrackTable;
