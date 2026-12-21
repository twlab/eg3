import React, { useState, useEffect, useCallback } from "react";

import findIndex from "lodash/findIndex";
import has from "lodash/has";
import remove from "lodash/remove";
import union from "lodash/union";
import uniq from "lodash/uniq";
import HubTrackTable from "./HubTrackTable";
import { TrackModel, ITrackModel, variableIsObject } from "wuepgg3-track";

import "./FacetTable.css";
import { ArrowsRightLeftIcon, ChevronLeftIcon } from "@heroicons/react/24/outline";

const DEFAULT_ROW = "Sample";
const DEFAULT_COLUMN = "Assay";
const UNUSED_META_KEY = "notused";

type FacetTableProps = {
  tracks: ITrackModel[];
  addedTracks: ITrackModel[];
  onTracksAdded?: (tracks: ITrackModel[]) => void;
  addTermToMetaSets: (keys: string[]) => void;
  addedTrackSets: Set<string>;
  publicTrackSets?: Set<string>;
  contentColorSetup: { color: string; background: string };
  setIsModalOpen?: (id: string | null) => void;
};

type FacetHeader = {
  name: string;
  expanded?: boolean;
  children?: Set<string>;
};

type FacetState = {
  tracks: TrackModel[];
  rowList: FacetHeader[];
  columnList: FacetHeader[];
  parent2children: Record<string, Set<string>>;
  child2ancestor: Record<string, string>;
  rowHeader: string;
  columnHeader: string;
  showModalId: string | null;
  modalFound: TrackModel[] | null;
  metaKeys: string[];
};

const FacetTable: React.FC<FacetTableProps> = ({
  tracks,
  onTracksAdded,
  addTermToMetaSets,
  addedTrackSets,
  setIsModalOpen
}) => {
  const [state, setState] = useState<FacetState>({
    tracks: [],
    rowList: [],
    columnList: [],
    parent2children: {},
    child2ancestor: {},
    rowHeader: "",
    columnHeader: "",
    showModalId: null,
    modalFound: null,
    metaKeys: [],
  });

  const initializeTracks = useCallback(
    (allTracks: ITrackModel[]) => {
      const allKeys = allTracks.map((track) => Object.keys(track.metadata ?? {}));
      const metaKeys = union(...allKeys);
      addTermToMetaSets(metaKeys);
      let parent2children: Record<string, Set<string>> = {};
      let child2ancestor: Record<string, string> = {};
      for (let meta of metaKeys) {
        parent2children[meta] = new Set();
        child2ancestor[meta] = meta;
      }
      const tracks: TrackModel[] = [];
      const rawtracks: (ITrackModel & { metadata: TrackModel["metadata"] })[] = [];
      for (let track of allTracks) {
        const metadata: TrackModel["metadata"] = {};
        for (let [metaKey, metaValue] of Object.entries(track.metadata ?? {})) {
          if (Array.isArray(metaValue)) {
            metaValue = uniq(metaValue);
            if (metaValue.length > 1) {
              for (let [idx, ele] of metaValue.entries()) {
                if (idx < metaValue.length - 1) {
                  if (!parent2children[ele]) {
                    parent2children[ele] = new Set();
                  }
                  parent2children[ele].add(metaValue[idx + 1]);
                  child2ancestor[ele] = metaKey;
                }
              }
            }
            parent2children[metaKey].add(metaValue[0]);
            child2ancestor[metaValue[0]] = metaKey;
          } else {
            if (variableIsObject(metaValue)) {
              parent2children[metaKey].add(metaValue.name);
              child2ancestor[metaValue.name] = metaKey;
            } else {
              parent2children[metaKey].add(metaValue);
              child2ancestor[metaValue] = metaKey;
            }
          }
          metadata[metaKey] = metaValue;
        }
        let newTrack = { ...track, metadata: metadata };
        rawtracks.push(newTrack);
      }
      for (let track of rawtracks) {
        const metadata: TrackModel["metadata"] = {};
        for (let [metaKey, metaValue] of Object.entries(track.metadata)) {
          let lastValue, newValue;
          if (Array.isArray(metaValue)) {
            lastValue = metaValue[metaValue.length - 1];
          } else {
            lastValue = metaValue;
          }
          if (has(parent2children, lastValue)) {
            if (Array.isArray(metaValue)) {
              newValue = [...metaValue, `(${lastValue})`];
            } else {
              newValue = [metaValue, `(${lastValue})`];
            }
            if (!parent2children[lastValue]) {
              parent2children[lastValue] = new Set();
            }
            parent2children[lastValue].add(`(${lastValue})`);
            metadata[metaKey] = newValue;
          } else {
            metadata[metaKey] = metaValue;
          }
        }
        let newTrack = { ...track, metadata: metadata };
        tracks.push(new TrackModel(newTrack));
      }
      const rowHeader = metaKeys.includes(DEFAULT_ROW)
        ? DEFAULT_ROW
        : metaKeys[0];
      let columnHeader =
        metaKeys.includes(DEFAULT_COLUMN) && DEFAULT_COLUMN !== rowHeader
          ? DEFAULT_COLUMN
          : metaKeys[1];
      const rowList = [
        {
          name: rowHeader,
          expanded: false,
          children: parent2children[rowHeader],
        },
      ];
      let columnList: FacetHeader[];
      if (columnHeader) {
        columnList = [
          {
            name: columnHeader,
            expanded: false,
            children: parent2children[columnHeader],
          },
        ];
      } else {
        columnList = [{ name: "--" }];
      }
      setState((prevState) => ({
        ...prevState,
        // The open cell is a snapshot of the old pool. Never offer its rows
        // after a hub is replaced or disconnected.
        showModalId: null,
        modalFound: null,
        rowList,
        columnList,
        tracks,
        parent2children,
        child2ancestor,
        metaKeys,
        rowHeader,
        columnHeader: columnHeader || UNUSED_META_KEY,
      }));
    },
    [addTermToMetaSets],
  );

  useEffect(() => {
    initializeTracks(tracks);
    setIsModalOpen?.(null);
  }, [tracks]);

  const handleOpenModal = (id: string, found: TrackModel[]) => {
    if (setIsModalOpen)
      setIsModalOpen(id)
    setState((prevState) => ({
      ...prevState,
      showModalId: id,
      modalFound: found,
    }));
  };

  const handleCloseModal = () => {
    if (setIsModalOpen)
      setIsModalOpen(null)
    setState((prevState) => ({
      ...prevState,
      showModalId: null,
      modalFound: null,
    }));
  };

  const toggleHeader = (event: React.MouseEvent<HTMLButtonElement>) => {
    const { name } = event.currentTarget;

    let attrList;
    if (state.child2ancestor[name] === state.rowHeader) {
      attrList = state.rowList;
    } else {
      attrList = state.columnList;
    }

    const index = findIndex(attrList, ["name", name]);

    const isExpanded = !attrList[index].expanded;
    const newAttr = { ...attrList[index], expanded: isExpanded };
    let newList = [...attrList];
    newList[index] = newAttr;
    if (isExpanded) {
      for (let item of state.parent2children[name]) {
        newList.splice(index + 1, 0, {
          name: item,
          expanded: false,
          children: state.parent2children[item],
        });
      }
    } else {
      newList = [
        ...newList.slice(0, index + 1),
        ...newList.slice(index + 1 + state.parent2children[name].size),
      ];
      removeChild(newList, name);
    }

    if (state.child2ancestor[name] === state.rowHeader) {
      setState((prevState) => ({ ...prevState, rowList: newList }));
    } else {
      setState((prevState) => ({ ...prevState, columnList: newList }));
    }
  };

  const removeChild = (list: FacetHeader[], parentName: string) => {
    if (state.parent2children[parentName]) {
      for (let item of state.parent2children[parentName]) {
        remove(list, (n) => n.name === item);
        removeChild(list, item);
      }
    }
    return list;
  };

  // Nesting depth of a header/value: 0 for the top-level header, 1 for its
  // direct children, 2 for grandchildren, etc. Walks the child2ancestor chain.
  const getLevel = (name: string) => {
    let level = 0;
    let cur = name;
    while (
      state.child2ancestor[cur] &&
      state.child2ancestor[cur] !== cur &&
      level < 20
    ) {
      cur = state.child2ancestor[cur];
      level++;
    }
    return level;
  };

  const INDENT_PX = 16;

  // Rendered as plain functions (not separate component types) so that
  // toggling expand/collapse does not remount the subtree and reset scroll.
  const renderColumnHeaders = (list: FacetHeader[]) => {
    const colClass = "facet-column-header";
    return (
      <>
        {list.map((element, idx) => {
          const hasChildren = element.children && element.children.size;
          const prefix = hasChildren ? (element.expanded ? "⊟" : "⊞") : "";
          const expandClass = hasChildren && element.expanded ? "expanded" : "";
          const level = getLevel(element.name);
          const divClass = `${colClass}${
            hasChildren && element.expanded ? " is-expanded" : ""
          }${level > 0 ? " is-child" : ""}`;
          return (
            <div
              key={`${element.name}-${idx}`}
              className={divClass}
              style={
                level > 0
                  ? { paddingLeft: `${level * INDENT_PX}px` }
                  : undefined
              }
            >
              {hasChildren ? (
                <button
                  name={element.name}
                  type="button"
                  onClick={toggleHeader}
                  className={expandClass}
                >
                  <span>
                    {prefix}
                    {element.name}
                  </span>
                </button>
              ) : (
                <button name={element.name} className="not-button">
                  <span>
                    {prefix}
                    {element.name}
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </>
    );
  };

  const renderRowHeaders = (list: FacetHeader[]) => {
    const rowClass = "facet-row-header";
    return (
      <>
        {list.map((element, idx) => {
          const hasChildren = element.children && element.children.size;
          const prefix = hasChildren ? (element.expanded ? "⊟" : "⊞") : "";
          const expandClass = hasChildren && element.expanded ? "expanded" : "";
          const level = getLevel(element.name);
          const divClass = `${rowClass}${
            hasChildren && element.expanded ? " is-expanded" : ""
          }${level > 0 ? " is-child" : ""}`;
          return (
            <div
              key={`${element.name}-${idx}`}
              className={divClass}
              style={
                level > 0
                  ? { paddingLeft: `${level * INDENT_PX}px` }
                  : undefined
              }
            >
              {hasChildren ? (
                <button
                  name={element.name}
                  type="button"
                  onClick={toggleHeader}
                  className={expandClass}
                >
                  <span>
                    {prefix}
                    {element.name}
                  </span>
                </button>
              ) : (
                <button name={element.name} className="not-button">
                  <span>
                    {prefix}
                    {element.name}
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </>
    );
  };

  const swapHeader = () => {
    let { rowHeader, columnHeader, rowList, columnList } = state;
    if (columnHeader === UNUSED_META_KEY) {
      return;
    }
    [rowHeader, columnHeader] = [columnHeader, rowHeader];
    [rowList, columnList] = [columnList, rowList];
    setState((prevState) => ({
      ...prevState,
      rowHeader,
      columnHeader,
      rowList,
      columnList,
    }));
  };

  const renderMatrixGrid = (
    rowList: FacetHeader[],
    columnList: FacetHeader[],
    columnHeader: string,
  ) => {
      const divs: React.ReactElement[] = [];
      if (columnHeader !== UNUSED_META_KEY) {
        for (let row of rowList) {
          for (let col of columnList) {
            if (row.expanded || col.expanded) {
              divs.push(<div key={`${row.name}-${col.name}`}></div>);
            } else {
              divs.push(
                <div key={`${row.name}-${col.name}`}>
                  {countTracks(row, col)}
                </div>,
              );
            }
          }
        }
      } else {
        for (let row of rowList) {
          if (row.expanded) {
            divs.push(<div key={`${row.name}-col`}></div>);
          } else {
            divs.push(
              <div key={`${row.name}-col`}>
                {countTracks(row)}
              </div>,
            );
          }
        }
      }

      return <>{divs}</>;
  };

  const trackMetadataBelongsTo = (
    tkMeta: string | string[],
    metaType: string,
  ) => {
    if (Array.isArray(tkMeta)) {
      return tkMeta.includes(metaType);
    } else {
      return tkMeta === metaType;
    }
  };

  const countTracks = (row: FacetHeader, col?: FacetHeader) => {
    const { tracks, rowHeader, columnHeader } = state;

    const found: TrackModel[] = [];
    for (let track of tracks) {
      if (!track.metadata[rowHeader]) continue;
      const tkRowInfo = variableIsObject(track.metadata[rowHeader])
        ? track.metadata[rowHeader]?.name
        : track.metadata[rowHeader];
      const tkColumnInfo = variableIsObject(track.metadata[columnHeader])
        ? track.metadata[columnHeader]?.name
        : track.metadata[columnHeader];
      if (
        row.name === rowHeader ||
        trackMetadataBelongsTo(tkRowInfo, row.name)
      ) {
        if (!col) {
          found.push(track);
        } else {
          if (!tkColumnInfo) {
            if (col.name === columnHeader) found.push(track);
            continue;
          }
          if (
            col.name === columnHeader ||
            trackMetadataBelongsTo(tkColumnInfo, col.name)
          ) {
            found.push(track);
          }
        }
      }
    }
    if (!found.length) return null;
    const id = `modal-${row.name}-${col?.name}`;
    const addUrls = found.filter(
      (tk) => addedTrackSets?.has(tk.url) || addedTrackSets?.has(tk.name),
    );
    return (
      <div>
        <button
          onClick={() => handleOpenModal(id, found)}
          className="facet-item"
          title={`View tracks (${addUrls.length} of ${found.length} displayed)`}
        >
          <span>{addUrls.length}</span>/{found.length}
        </button>
      </div>
    );
  };

  useEffect(() => {
    return () => {
      if (setIsModalOpen)
        setIsModalOpen(null)
    }
  }, []);
  const renderHeaderSelection = (isColumn: boolean) => {
    let stateToRead, otherState, changeCallback;
    if (isColumn) {
      stateToRead = state.columnHeader;
      otherState = state.rowHeader;
      changeCallback = handleColumnChange;
    } else {
      stateToRead = state.rowHeader;
      otherState = state.columnHeader;
      changeCallback = handleRowChange;
    }

    return (
      <label>
        {isColumn ? "Column" : "Row"}
        <select value={stateToRead} onChange={changeCallback}>
          {state.metaKeys
            .filter((metaKey) => metaKey !== otherState)
            .map((metaKey) => (
              <option key={metaKey} value={metaKey}>
                {metaKey}
              </option>
            ))}
          {isColumn && (
            <>
              <option key="disabled" disabled>
                ────
              </option>
              <option key={UNUSED_META_KEY} value={UNUSED_META_KEY}>
                Not used
              </option>
            </>
          )}
        </select>
      </label>
    );
  };

  const handleRowChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedMetaKey = event.currentTarget.value;
    setState((prevState) => ({
      ...prevState,
      rowHeader: selectedMetaKey,
      rowList: [
        {
          name: selectedMetaKey,
          expanded: false,
          children: state.parent2children[selectedMetaKey],
        },
      ],
    }));
  };

  const handleColumnChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedMetaKey = event.currentTarget.value;
    if (selectedMetaKey === UNUSED_META_KEY) {
      setState((prevState) => ({
        ...prevState,
        columnHeader: UNUSED_META_KEY,
        columnList: [{ name: "--" }],
      }));
    } else {
      setState((prevState) => ({
        ...prevState,
        columnHeader: selectedMetaKey,
        columnList: [
          {
            name: selectedMetaKey,
            expanded: false,
            children: state.parent2children[selectedMetaKey],
          },
        ],
      }));
    }
  };

  if (!state.tracks.length) {
    return <p className="eg-panel-section eg-panel-note">Load a data hub to browse its tracks by metadata.</p>;
  }
  if (state.showModalId && state.modalFound) {
    return (
      <div className="eg-facet-results" role="region" aria-label="Facet tracks">
        <button type="button" autoFocus className="eg-panel-link" onClick={handleCloseModal}>
          <ChevronLeftIcon width={15} aria-hidden="true" /> Back to facet table
        </button>
        <HubTrackTable
          key={state.showModalId}
          tracks={state.modalFound}
          addedTrackSets={addedTrackSets}
          onTracksAdded={onTracksAdded}
          rowHeader={state.rowHeader}
          columnHeader={state.columnHeader}
        />
      </div>
    );
  }
  return (
    <div className="facet-container">
      <div className="facet-config">
        {renderHeaderSelection(false)}
        <button
          type="button"
          className="eg-action eg-outline"
          title="Swap row and column"
          aria-label="Swap row and column"
          onClick={swapHeader}
          disabled={state.columnHeader === UNUSED_META_KEY}
        >
          <ArrowsRightLeftIcon width={16} aria-hidden="true" />
        </button>
        {renderHeaderSelection(true)}
      </div>
      <p className="eg-panel-note">Select a count to browse tracks. Counts show displayed tracks out of the total.</p>
      <div className="facet-outer">
        <div
          className="facet-content"
          style={{ "--colNum": Math.max(1, state.columnList.length) + 1 } as React.CSSProperties}
        >
          <div className="facet-holder"></div>
          {renderColumnHeaders(state.columnList)}
          {renderRowHeaders(state.rowList)}
          {renderMatrixGrid(state.rowList, state.columnList, state.columnHeader)}
        </div>
      </div>
    </div>
  );
};

export default FacetTable;
