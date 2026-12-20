import { useMemo, useState } from "react";
import {
  ArrowDownIcon, ArrowUpIcon, ChevronDoubleUpIcon, ChevronDoubleDownIcon,
  MagnifyingGlassIcon, PlusIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import type { ITrackModel } from "wuepgg3-track";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { moveTracks, restoreTracks, selectTracks, trackIds, type Move } from "@/lib/trackList";
import { indexTrackRows, trackAccession } from "./publicHubSearch";
import "./TrackDirectory.css";
import "./TrackList.css";

interface Props {
  genome: string;
  displayed: ITrackModel[];
  removed: ITrackModel[];
  onChange: (tracks: ITrackModel[]) => void;
}

function labelFor(track: ITrackModel) {
  return String(track.options?.label || track.label || track.name || "Untitled track");
}

const moves = [
  ["top", "Move to top", ChevronDoubleUpIcon],
  ["up", "Move up one row", ArrowUpIcon],
  ["down", "Move down one row", ArrowDownIcon],
  ["bottom", "Move to bottom", ChevronDoubleDownIcon],
] as const;

function TrackTable({ rows, positions, onAction, onSelect }: {
  rows: ITrackModel[];
  positions?: Map<ITrackModel, number>;
  onAction: (track: ITrackModel) => void;
  onSelect?: (track: ITrackModel, checked: boolean) => void;
}) {
  const action = onSelect ? "Remove" : "Add";
  const Icon = onSelect ? XMarkIcon : PlusIcon;
  return (
    <table aria-label={onSelect ? "Displayed tracks" : "Removed tracks"}>
      <thead>
        <tr>
          <th scope="col">Label</th>
          <th scope="col" className="track-type">Track type</th>
          <th scope="col" className="track-action">{action}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(track => {
          const label = labelFor(track);
          const title = action + " " + label;
          const accession = trackAccession(track);
          const content = (
            <span className="eg-list-name">
              {label}
              {accession && !label.includes(accession) && <small>{accession}</small>}
            </span>
          );
          return (
            <tr key={track.id} data-checked={onSelect && track.isSelected || undefined}>
              <td>
                {onSelect ? (
                  <label className="eg-list-entry">
                    <input type="checkbox" checked={!!track.isSelected} aria-label={"Select " + label}
                      onChange={event => onSelect(track, event.target.checked)} />
                    <span className="eg-list-position">{positions?.get(track)}</span>
                    {content}
                  </label>
                ) : content}
              </td>
              <td className="track-type">{track.type || track.filetype}</td>
              <td className="track-action">
                <button type="button" className={onSelect ? "track-remove" : undefined}
                  aria-label={title} title={title}
                  onMouseDown={event => event.stopPropagation()}
                  onClick={() => onAction(track)}>
                  <Icon aria-hidden="true" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function TrackList({ genome, displayed, removed, onChange }: Props) {
  useExpandedNavigationTab();
  const [search, setSearch] = useState("");
  const query = search.trim();
  const findDisplayed = useMemo(() => indexTrackRows(displayed, genome), [displayed, genome]);
  const findRemoved = useMemo(() => indexTrackRows(removed, genome), [removed, genome]);
  const positions = useMemo(() => new Map(displayed.map((track, i) => [track, i + 1])), [displayed]);
  const rows = findDisplayed(query);
  const restorable = findRemoved(query);
  const selected = rows.filter(track => track.isSelected);
  const ids = trackIds(selected);
  const hiddenCount = displayed.filter(track => track.isSelected).length - selected.length;
  const all = rows.length > 0 && selected.length === rows.length;
  const atTop = selected.every((track, i) => displayed[i] === track);
  const atBottom = selected.every((track, i) => displayed[displayed.length - selected.length + i] === track);
  const remove = (targets: Set<string>) => onChange(displayed.filter(track => !targets.has(String(track.id))));
  const move = (direction: Move) => onChange(moveTracks(displayed, ids, direction));

  return (
    <div className="eg-track-directory eg-track-list">
      <div className="eg-list-tools">
        <label className="track-filter">
          <MagnifyingGlassIcon aria-hidden="true" />
          <input type="search" aria-label="Search track list"
            placeholder="Search label, type, hub or metadata"
            value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        {!!displayed.length && (
          <div className="eg-list-actions">
            <label>
              <input type="checkbox" checked={all} disabled={!rows.length}
                ref={input => { if (input) input.indeterminate = selected.length > 0 && !all; }}
                onChange={event => onChange(selectTracks(displayed, trackIds(rows), event.target.checked))} />
              {query ? "Select matches" : "Select all"}
            </label>
            <div className="eg-list-move" role="group" aria-label="Move selected tracks">
              {moves.map(([key, title, Icon]) => (
                <button type="button" key={key} title={title} aria-label={title}
                  disabled={key === "up" || key === "top" ? atTop : atBottom}
                  onClick={() => move(key)}>
                  <Icon aria-hidden="true" />
                </button>
              ))}
            </div>
            <button type="button" className="eg-list-remove" disabled={!selected.length}
              onClick={() => remove(ids)}>
              <XMarkIcon aria-hidden="true" />Remove{selected.length ? " (" + selected.length + ")" : ""}
            </button>
          </div>
        )}
        {hiddenCount > 0 && (
          <div className="eg-list-hidden">
            {hiddenCount} selected outside this search. Actions apply to matches only.
            <button type="button" onClick={() => setSearch("")}>Show all</button>
          </div>
        )}
      </div>
      <section>
        <header>
          <h3>Displayed tracks</h3>
          <span role="status">{query && rows.length + " of "}{displayed.length}
            {selected.length > 0 && " · " + selected.length + " selected"}</span>
        </header>
        {rows.length ? (
          <TrackTable rows={rows} positions={positions}
            onSelect={(track, checked) => onChange(selectTracks(displayed, trackIds([track]), checked))}
            onAction={track => remove(trackIds([track]))} />
        ) : (
          <p className="track-empty">{displayed.length ? "No matching tracks." : "No tracks displayed."}</p>
        )}
      </section>
      {removed.length > 0 && (
        <section>
          <header>
            <h3>Removed tracks</h3>
            <span>{query && restorable.length + " of "}{removed.length}</span>
            {restorable.length > 1 && (
              <button className="eg-list-restore" type="button"
                onClick={() => onChange(restoreTracks(displayed, restorable))}>
                <PlusIcon aria-hidden="true" />{query ? "Restore matches" : "Restore all"} ({restorable.length})
              </button>
            )}
          </header>
          {restorable.length ? (
            <TrackTable rows={restorable} onAction={track => onChange(restoreTracks(displayed, [track]))} />
          ) : <p className="track-empty">No matching tracks.</p>}
        </section>
      )}
    </div>
  );
}
