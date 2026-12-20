import { useState } from "react";
import { MagnifyingGlassIcon, PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import type { ITrackModel } from "wuepgg3-track";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import "./TrackDirectory.css";

type TrackListProps = {
  addedTracks: ITrackModel[];
  onTracksAdded: (track: ITrackModel) => void;
  onTrackRemoved: (trackId: string | number) => void;
  savedDeleteTrackList: ITrackModel[];
  addTracktoAvailable: (track: ITrackModel) => void;
  removeTrackFromAvailable: (trackId: string | number) => void;
};

function labelFor(track: ITrackModel) {
  return track.options?.label || track.label || track.name || "Untitled track";
}

function TrackTable({ tracks, query, action, onAction }: {
  tracks: ITrackModel[];
  query: string;
  action: "Remove" | "Add";
  onAction: (track: ITrackModel) => void;
}) {
  const heading = action === "Remove" ? "Displayed tracks" : "Removed tracks";
  const Icon = action === "Remove" ? XMarkIcon : PlusIcon;
  const matches = query
    ? tracks.filter(track => [labelFor(track), track.name, track.type, track.filetype]
        .some(value => String(value ?? "").toLowerCase().includes(query)))
    : tracks;

  return (
    <section>
      <header>
        <h3>{heading}</h3>
        <span>{query && `${matches.length} of `}{tracks.length}</span>
      </header>
      {matches.length === 0 ? (
        <p className="track-empty">{tracks.length ? "No matching tracks." : "No tracks displayed."}</p>
      ) : (
        <table aria-label={heading}>
          <thead>
            <tr>
              <th scope="col">Label</th>
              <th scope="col" className="track-type">Track type</th>
              <th scope="col" className="track-action">{action}</th>
            </tr>
          </thead>
          <tbody>
            {matches.map(track => {
              const label = labelFor(track);
              const title = `${action} ${label}`;
              return (
                <tr key={track.id}>
                  <td>{label}</td>
                  <td className="track-type">{track.type || track.filetype}</td>
                  <td className="track-action">
                    <button
                      type="button"
                      className={action === "Remove" ? "track-remove" : undefined}
                      aria-label={title}
                      title={title}
                      onMouseDown={e => e.stopPropagation()}
                      onClick={() => onAction(track)}
                    >
                      <Icon aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function TrackList({
  addedTracks,
  onTracksAdded,
  onTrackRemoved,
  savedDeleteTrackList,
  addTracktoAvailable,
  removeTrackFromAvailable,
}: TrackListProps) {
  useExpandedNavigationTab();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();

  return (
    <div className="eg-track-directory">
      <label className="track-filter">
        <MagnifyingGlassIcon aria-hidden="true" />
        <input
          type="search"
          aria-label="Search track list"
          placeholder="Search by label or track type"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </label>
      <TrackTable
        tracks={addedTracks}
        query={query}
        action="Remove"
        onAction={track => {
          onTrackRemoved(track.id);
          addTracktoAvailable(track);
        }}
      />
      {savedDeleteTrackList.length > 0 && (
        <TrackTable
          tracks={savedDeleteTrackList}
          query={query}
          action="Add"
          onAction={track => {
            removeTrackFromAvailable(track.id);
            onTracksAdded(track);
          }}
        />
      )}
    </div>
  );
}
