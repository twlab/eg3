import { useMemo, useState } from "react";
import { ChevronDownIcon, InformationCircleIcon } from "@heroicons/react/20/solid";
import { useNavigation, type NavigationComponentProps } from "@/components/core-navigation/NavigationStack";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { addTracks, selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { disconnectUcscHub, selectUcscHubs } from "@/lib/redux/slices/hubSlice";
import { hubModels, type ConnectedHub } from "@/lib/ucscConnection";
import type { UcscPreview, UcscTrack } from "@/lib/ucscPublicHubs";
import "./UcscHubs.css";

type Entry = UcscTrack | UcscPreview;

type Group = {
  id: string;
  label: string;
  children: Map<string, Group>;
  tracks: Entry[];
  descendants: Entry[];
};

function groupTracks(tracks: Entry[]) {
  const roots = new Map<string, Group>();
  const ids: string[] = [];
  for (const track of tracks) {
    let children = roots;
    let group: Group | undefined;
    for (const [i, label] of track.groupPath.entries()) {
      group = children.get(label);
      if (!group) {
        const id = JSON.stringify(track.groupPath.slice(0, i + 1));
        group = { id, label, tracks: [], children: new Map(), descendants: [] };
        children.set(label, group);
        ids.push(id);
      }
      group.descendants.push(track);
      children = group.children;
    }
    group?.tracks.push(track);
  }
  return { roots: [...roots.values()], ids };
}

export default function UcscTrackPicker({ params }: NavigationComponentProps) {
  const hub = useAppSelector(selectUcscHubs).find(item => item.id === params?.id);
  return (
    <>
      {!params?.expanded && <ExpandPicker />}
      {hub ? <Picker key={hub.id} hub={hub} /> : <p className="p-4">This hub is no longer connected.</p>}
    </>
  );
}

// The public directory owns the expanded panel until the user leaves it.
function ExpandPicker() {
  useExpandedNavigationTab();
  return null;
}

function Picker({ hub }: { hub: ConnectedHub }) {
  const { pop } = useNavigation();
  const dispatch = useAppDispatch();
  const session = useAppSelector(selectCurrentSession);
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState(new Set<string>());
  const [details, setDetails] = useState<Entry>();
  const entries: Entry[] = hub.preview ?? hub.tracks;
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [addedCount, setAddedCount] = useState(0);
  const [closed, setClosed] = useState(() => new Set(
    entries.length > 500 ? groupTracks(entries).ids.slice(1) : [],
  ));
  const added = useMemo(() => new Set(session?.tracks
    .filter(track => (track.metadata?.genome || session.genomeId) === hub.genome)
    .map(track => track.url)), [hub.genome, session]);
  const selectable = hub.tracks.filter(track => !added.has(track.url));
  const selected = selectable.filter(track => checked.has(track.url));
  const term = query.trim().toLowerCase();
  const filtered = useMemo(() => term ? entries.filter(track =>
    [track.name, track.type, ...track.groupPath, ...Object.values(track.metadata)]
      .some(value => value.toLowerCase().includes(term))) : entries, [term, entries]);
  const { roots, ids } = useMemo(() => groupTracks(filtered), [filtered]);
  const hasDefaults = selectable.some(track => track.defaultSelected);
  function select(tracks: UcscTrack[], on: boolean) {
    setAddedCount(0);
    setChecked(prev => {
      const next = new Set(prev);
      for (const track of tracks) {
        if (!added.has(track.url) && on) next.add(track.url);
        else next.delete(track.url);
      }
      return next;
    });
  }

  function renderGroup(group: Group) {
    const collapsed = closed.has(group.id);
    const available = group.descendants.filter((t): t is UcscTrack => t.url !== undefined && !added.has(t.url));
    const count = available.filter(t => checked.has(t.url)).length;
    const limit = limits[group.id] ?? 60;
    return (
      <section className="ucsc-group" key={group.id}>
        <div className="ucsc-group-bar">
          <button className="ucsc-toggle" aria-expanded={!collapsed} onClick={() => {
            const next = new Set(closed);
            if (collapsed) next.delete(group.id);
            else next.add(group.id);
            setClosed(next);
          }}>
            <ChevronDownIcon className="size-4 shrink-0" />
            <span>{group.label}</span>
            <span className="ucsc-total">{group.descendants.length}</span>
          </button>
          {!hub.preview && <div className="ucsc-actions">
            {count > 0 && <span>{count} selected</span>}
            <button disabled={!available.length || count === available.length}
              aria-label={"Select all in " + group.label} onClick={() => select(available, true)}>All</button>
            <button disabled={!count}
              aria-label={"Clear selections in " + group.label} onClick={() => select(available, false)}>None</button>
          </div>}
        </div>
        {!collapsed && <>
          {group.tracks.length > 0 && <div className="ucsc-grid">
            {group.tracks.slice(0, limit).map(track => {
              const shown = track.url !== undefined && added.has(track.url);
              return (
                <div className="ucsc-item" key={track.url ?? track.metadata["UCSC track"]}>
                  <label title={shown ? "Already displayed" : track.metadata.Description || track.name}>
                    {track.url !== undefined && <input type="checkbox" checked={shown || checked.has(track.url)} disabled={shown}
                      onChange={event => select([track], event.target.checked)} />}
                    <span>{track.name}</span>
                  </label>
                  <button type="button" aria-label={"Details for " + track.name}
                    aria-expanded={details === track} onClick={() => setDetails(details === track ? undefined : track)}>
                    <InformationCircleIcon className="size-4" />
                  </button>
                  {details === track && <div className="ucsc-details">
                    <strong>{track.name}</strong>
                    {Object.entries(track.metadata).map(([key, value]) =>
                      <div key={key}><b>{key}</b> {value}</div>)}
                    {track.url && <a href={track.url} target="_blank" rel="noopener noreferrer">{track.type} file ↗</a>}
                  </div>}
                </div>
              );
            })}
          </div>}
          {group.tracks.length > limit && <button className="ucsc-more" onClick={() =>
            setLimits(prev => ({ ...prev, [group.id]: limit + 60 }))}>
            Show {Math.min(group.tracks.length - limit, 60)} more
          </button>}
          {[...group.children.values()].map(renderGroup)}
        </>}
      </section>
    );
  }

  return (
    <div className="ucsc-ui ucsc-picker">
      <header>
        <div className="ucsc-title">
          <span className="ucsc-badge">{hub.genome}</span>
          <h3>{hub.name}</h3>
        </div>
        {hub.description && hub.description !== hub.name && <p>{hub.description}</p>}
        <div className="ucsc-links">
          {hub.url.startsWith("https://") && <a href={hub.url} target="_blank" rel="noopener noreferrer">Hub file ↗</a>}
          {hub.descriptionUrl?.startsWith("https://") &&
            <a href={hub.descriptionUrl} target="_blank" rel="noopener noreferrer">Project website ↗</a>}
          <button title="Disconnect this hub and keep displayed tracks" onClick={() => {
            dispatch(disconnectUcscHub(hub.id));
            pop();
          }}>Disconnect hub</button>
        </div>
        {hub.preview ? <p className="ucsc-note">
          <strong>Metadata only.</strong> This hub lists HTTP files. Ask the provider for HTTPS files with CORS enabled to display tracks.
        </p> : !!hub.skipped && <p className="ucsc-note">Skipped {hub.skipped.toLocaleString()} duplicate or unsupported {hub.skipped === 1 ? "entry" : "entries"}.
          {hub.insecure > 0 && ` ${hub.insecure} use HTTP.`}</p>}
      </header>
      <div className="ucsc-controls">
        <input type="search" aria-label="Search tracks in this hub" placeholder="Search tracks, groups or metadata"
          value={query} onChange={event => { setQuery(event.target.value); setClosed(new Set()); setDetails(undefined); }} />
        <div className="ucsc-toolbar">
          <span role="status">{term && filtered.length + " of "}{entries.length.toLocaleString()} {entries.length === 1 ? "track" : "tracks"}</span>
          <button onClick={() => setClosed(new Set())}>Expand all</button>
          <button onClick={() => setClosed(new Set(ids))}>Collapse all</button>
        </div>
      </div>
      <div className="ucsc-results">
        {roots.map(renderGroup)}
        {!filtered.length && <p>No matching tracks. Try a sample, assay or group.</p>}
      </div>
      {!hub.preview && <footer>
        <div className="ucsc-actions">
          {hasDefaults && <button title="Replace the selection with this hub’s visible tracks"
            onClick={() => { setChecked(new Set(selectable.filter(t => t.defaultSelected).map(t => t.url))); setAddedCount(0); }}>
            Hub defaults
          </button>}
          <button disabled={!selected.length} onClick={() => setChecked(new Set())}>Clear selection</button>
        </div>
        {selected.length > 100 && <span role="status">Loading this many tracks may slow down your browser.</span>}
        {addedCount > 0 && <span role="status">Added {addedCount}</span>}
        <button className="ucsc-primary" disabled={!selected.length} onClick={() => {
          dispatch(addTracks(hubModels(hub, selected)));
          setAddedCount(selected.length);
          setChecked(new Set());
        }}>
          {selected.length ? `Add ${selected.length} ${selected.length === 1 ? "track" : "tracks"}` : "Add selected"}
        </button>
      </footer>}
    </div>
  );
}
