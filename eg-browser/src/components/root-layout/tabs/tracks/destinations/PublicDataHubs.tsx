import { useMemo, useState, useEffect, useRef } from "react";
import groupBy from "lodash/groupBy";
import { useStore } from "react-redux";
import type { RootState } from "@/lib/redux/createStore";
import { useHubAssemblies, type PublicHub } from "./useHubAssemblies";

import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectCurrentSession,
  selectCurrentSessionId,
  addTracks,
} from "@/lib/redux/slices/browserSlice";

import { UcscResults } from "./UcscDirectory";
import PublicSearch from "./PublicSearch";
import { useUcscDirectory } from "./useUcscDirectory";
import FacetTable from "./FacetTable";
import PanelDialog from "@/components/ui/panel/PanelDialog";
import { useFacetTracks } from "./useFacetTracks";
import { indexLoadedTracks, searchHubs, trackAccession, trackGenome, trackKey } from "./publicHubSearch";
import { PlusIcon, CheckIcon, XMarkIcon } from "@heroicons/react/24/solid";
import { InformationCircleIcon } from "@heroicons/react/24/outline";
import { ITrackModel } from "wuepgg3-track";

import {
  addPublicTracksPool,
  selectLoadedPublicHub,
  selectPublicTracksPool,
  updateLoadedPublicHub,
} from "@/lib/redux/slices/hubSlice";

// Local Hooks
import { useElementGeometry } from "@/lib/hooks/useElementGeometry";
import useExpandedNavigationTab from "../../../../../lib/hooks/useExpandedNavigationTab";

// wuepgg3-track Imports
import { DataHubParser, Json5Fetcher } from "wuepgg3-track";

const PAGE_SIZE = 25;
type SearchMode = "hubs" | "tracks";
type HubStatus = { loading?: boolean; error?: string; count?: number };
export function SearchPublicData() {
  const session = useAppSelector(selectCurrentSession);
  return session && <Directory key={session.id + "/" + session.genomeId} unified />;
}

export default function PublicDataHubs() {
  return <Directory unified={false} />;
}

// Both entry points share hub connections, track identity and load state.
function Directory({ unified }: { unified: boolean }) {
  useExpandedNavigationTab();
  const loadedPublicHub = useAppSelector(selectLoadedPublicHub);
  const dispatch = useAppDispatch();
  const currentSession = useAppSelector(selectCurrentSession);
  const [mode, setMode] = useState<SearchMode>("hubs");
  const [queries, setQueries] = useState({ hubs: "", tracks: "" });
  const [limit, setLimit] = useState(PAGE_SIZE);
  const searchQuery = queries[mode];
  const loaded = mode === "tracks";
  const searchingTracks = (loaded || unified) && !!searchQuery.trim();
  const genome = currentSession?.genomeId ?? "";
  // Local assemblies may reuse a reference ID. Their own declared hubs
  // are valid, but a matching name alone cannot establish UCSC coordinates.
  const customPrimary = unified && currentSession?.customGenome ? genome : undefined;
  const publicTracksPool = useFacetTracks("public", loaded || searchingTracks, customPrimary);
  const store = useStore<RootState>();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const [status, setStatus] = useState<Record<string, HubStatus>>({});
  const requests = useRef(new Map<string, AbortController>());
  const [infoHub, setInfoHub] = useState<PublicHub | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const assemblies = useHubAssemblies();
  const genomes = useMemo(() => assemblies.map(config => config.id), [assemblies]);
  const scope = JSON.stringify(genomes);
  const searchingHubs = !loaded && !!queries.hubs.trim();
  const [source, setSource] = useState("All");
  const ucscGenomes = useMemo(() => genomes.filter(id => id !== customPrimary), [genomes, customPrimary]);
  const ucsc = useUcscDirectory(ucscGenomes, queries.hubs, searchingHubs && ucscGenomes.length > 0);
  const hasLoadedTracks = publicTracksPool.length > 0 ||
    ucsc.loaded.some(hub => hub.source === "public" && hub.tracks.length > 0);
  const showWashu = !searchingHubs || source !== "UCSC";
  const showUcsc = searchingHubs && source !== "WashU";
  useEffect(() => {
    const pending = requests.current;
    setStatus({});
    setInfoHub(null);
    return () => {
      pending.forEach(controller => controller.abort());
      pending.clear();
    };
  }, [scope, sessionId]);

  const hubs = useMemo(() => assemblies.flatMap(config =>
    (config.publicHubList ?? []).map(hub => ({ ...hub, genome: config.id }))),
  [assemblies]);

  const filtered = useMemo(() => searchHubs(hubs, queries.hubs), [hubs, queries.hubs]);
  const groupedHubs = groupBy(filtered, "collection");
  const searchTracks = useMemo(() => {
    if (!searchingTracks) return null;
    const tracks = unified ? publicTracksPool.filter(track => genomes.includes(trackGenome(track, genome))) : publicTracksPool;
    return indexLoadedTracks(tracks, genome);
  }, [searchingTracks, publicTracksPool, genome, unified, genomes]);
  const results = useMemo(() => searchTracks?.(searchQuery) ?? [], [searchTracks, searchQuery]);
  const displayed = new Set(currentSession?.tracks.map(track => trackKey(track, genome)));

  function changeSearch(next: SearchMode, query = queries[next]) {
    if (next === "hubs" && !query.trim()) setSource("All");
    if (next !== mode || query !== searchQuery) ucsc.cancelPending();
    setMode(next);
    setQueries(prev => ({ ...prev, [next]: query }));
    setLimit(PAGE_SIZE);
    rootRef.current?.scrollIntoView({ block: "start" });
  }

  function onTracksAdded(tracks: ITrackModel[]) {
    // Hub requests can finish after a different hub or a manual addition.
    const session = selectCurrentSession(store.getState());
    if (!session || session.id !== sessionId) return;
    const seen = new Set(session.tracks.map(track => trackKey(track, session.genomeId)));
    const fresh = tracks.filter(track => {
      const key = trackKey(track, session.genomeId);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (fresh.length) dispatch(addTracks(fresh));
  }

  const loadHub = async (hub: PublicHub) => {
    const key = hub.url;
    if (requests.current.has(key)) return;
    const controller = new AbortController();
    requests.current.set(key, controller);
    const report = (result: HubStatus) => setStatus(prev => ({ ...prev, [key]: result }));
    report({ loading: true });
    try {
      const raw = await new Json5Fetcher().get(hub.url, controller.signal);
      // Another hub may have finished, or the user may have switched sessions.
      const state = store.getState();
      const session = selectCurrentSession(state);
      if (controller.signal.aborted || !session || selectCurrentSessionId(state) !== sessionId) return;
      if (selectLoadedPublicHub(state)[key]) {
        report({});
        return;
      }
      const tracks = new DataHubParser().getTracksInHub(
        raw, hub.name, hub.genome, hub.oldHubFormat, hub.oldHubFormat ? 1 : 0,
        hub.url.slice(0, hub.url.lastIndexOf("/")).replace(/\/+$/, ""),
      );
      if (!tracks.length) {
        report({ error: "This hub is empty." });
        return;
      }
      dispatch(addPublicTracksPool([...selectPublicTracksPool(state), ...tracks]));
      const defaults = tracks.filter(track => track.showOnHubLoad);
      if (defaults.length) onTracksAdded(defaults);
      dispatch(updateLoadedPublicHub({ ...selectLoadedPublicHub(state), [key]: true }));
      report({ count: tracks.length });
    } catch {
      if (!controller.signal.aborted) report({ error: "Could not load this hub. Use + to retry." });
    } finally {
      if (requests.current.get(key) === controller) requests.current.delete(key);
    }
  };

  const renderHubItem = (hub: PublicHub) => {
    const key = hub.url;
    const { loading, error, count } = status[key] ?? {};
    const isLoaded = loadedPublicHub[key];
    const total = count ?? hub.numTracks;
    const trackCount = total != null && `${total.toLocaleString()} ${total === 1 ? "track" : "tracks"}`;
    return (
      <div key={key} className={searchingHubs ? "ucsc-directory-row" : "py-1 text-primary dark:text-white"}>
        <div className={searchingHubs ? "contents" : "flex items-center justify-between gap-2 text-sm"}>
          <div className="min-w-0 break-words">
            {searchingHubs ? <strong>{hub.name}</strong> : <>
              <span className="mr-2 text-gray-500 dark:text-gray-300">{hub.genome}</span>
              {hub.name}
            </>}
            <button
              className="inline-flex align-middle ml-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800"
              type="button"
              aria-haspopup="dialog"
              onClick={() => setInfoHub(hub)}
              aria-label={`More info about ${hub.name}`}
            >
              <InformationCircleIcon className="size-4" />
            </button>
            {searchingHubs && <div className="ucsc-links">{hub.genome}{trackCount && ` · ${trackCount}`}</div>}
            {error && <p className="text-xs text-red-700 dark:text-red-300" role="alert">{error}</p>}
          </div>
          <div className="flex items-center flex-shrink-0 gap-2">
            {!searchingHubs && trackCount && <span className="text-xs">{trackCount}</span>}
            <button
              className={searchingHubs ? "ucsc-open flex items-center gap-1" : `size-7 rounded-md flex items-center justify-center ${isLoaded
                ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200"
                : "bg-secondary hover:bg-purple-200 dark:bg-dark-secondary dark:text-dark-primary"}`}
              aria-label={`${isLoaded ? "Loaded" : loading ? "Loading" : "Load"} ${hub.name} for ${hub.genome}`}
              onClick={() => loadHub(hub)}
              disabled={isLoaded || loading}
            >
              {loading ? <span className="size-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
                : isLoaded ? <CheckIcon className="size-4" /> : <PlusIcon className="size-4" />}
              {searchingHubs && (isLoaded ? "Loaded" : loading ? "Loading…" : "Load")}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const searchBarGeometry = useElementGeometry();

  const renderSearchBar = () => (
    <div
      ref={searchBarGeometry.ref}
      className="sticky top-0 z-20 bg-white dark:bg-dark-background pb-1"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 py-1">
        <div role="group" aria-label="Search in" className="inline-flex gap-1 text-sm">
          {(["hubs", "tracks"] as const).map(key => (
            <button key={key} type="button" aria-pressed={mode === key}
              className={`rounded px-2 py-1 font-medium ${mode === key
                ? "bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100"
                : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"}`}
              onClick={() => changeSearch(key)}>
              {key === "hubs" ? "Hubs" : "Loaded tracks"}
            </button>
          ))}
        </div>
        <span className="text-xs text-gray-600 dark:text-gray-300" role="status">
          {loaded ? searchingTracks
            ? `${results.length.toLocaleString()} ${results.length === 1 ? "match" : "matches"}`
            : `${publicTracksPool.length.toLocaleString()} loaded`
            : searchingHubs ? genomes.join(" · ") : `${hubs.length} WashU ${hubs.length === 1 ? "hub" : "hubs"}`}
        </span>
      </div>
      <div className="flex items-center gap-1">
        <input type="search" aria-label={loaded ? "Search loaded tracks" : "Search hubs"}
          placeholder={loaded ? "Track, sample, assay or hub" : "Search WashU and UCSC hubs"}
          value={searchQuery} onChange={event => changeSearch(mode, event.target.value)}
          className="public-hub-query min-w-0 flex-1 px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 bg-white dark:bg-dark-background text-primary dark:text-white"
        />
        {searchQuery && <button type="button" aria-label="Clear search" className="p-1"
          onClick={() => changeSearch(mode, "")}><XMarkIcon className="size-4" /></button>}
      </div>
      {searchingHubs && (
        <div role="group" aria-label="Hub source" className="flex flex-wrap items-center gap-1 pt-2 text-xs">
          {["All", "WashU", "UCSC"].map(name => (
            <button key={name} type="button" aria-pressed={source === name} onClick={() => {
              ucsc.cancelPending();
              setSource(name);
              rootRef.current?.scrollIntoView({ block: "start" });
            }} className={`rounded px-2 py-1 ${source === name
              ? "bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100"
              : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"}`}>
              {name}{name === "WashU" ? " · " + filtered.length : name === "UCSC" && ucsc.ready ? " · " + ucsc.count : ""}
            </button>
          ))}
        </div>
      )}
      {hasLoadedTracks && (
        <div className="pt-1 text-xs text-gray-600 dark:text-gray-300">
          {loaded ? "Search covers loaded WashU hubs and connected public UCSC hubs." : (
            <button type="button" className="underline text-blue-700 dark:text-blue-300"
              onClick={() => changeSearch("tracks", "")}>
              View tracks in the facet table
            </button>
          )}
        </div>
      )}
    </div>
  );

  const renderMatches = (preview?: number) => (
    <div className="text-sm text-primary dark:text-white">
      {!results.length && <p className="py-3">No loaded tracks match your search.</p>}
      {results.slice(0, preview ?? limit).map(track => {
        const key = trackKey(track, genome);
        const added = displayed.has(key);
        const label = track.options?.label || track.label || track.name || track.url;
        return (
          <div key={key} className={unified ? "ucsc-directory-row" : "flex items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-700 py-2"}>
            <div className="min-w-0 break-words">
              <div className="font-medium">{label}</div>
              <div className="text-xs text-gray-600 dark:text-gray-300">
                {[trackGenome(track, genome), track.type, track.datahub, trackAccession(track)].filter(Boolean).join(" · ")}
              </div>
            </div>
            <button type="button" disabled={added} aria-label={`${added ? "Displayed" : "Add"} ${label}`}
              className={unified ? "ucsc-open" : "shrink-0 rounded px-2 py-1 text-blue-700 hover:bg-blue-50 disabled:text-gray-500 dark:text-blue-300 dark:hover:bg-gray-800 dark:disabled:text-gray-400"}
              onClick={() => onTracksAdded([track])}>
              {added ? "Displayed" : "+ Add"}
            </button>
          </div>
        );
      })}
      {!preview && results.length > limit && <button type="button"
        className="my-2 text-blue-700 dark:text-blue-300 underline"
        onClick={() => setLimit(value => value + PAGE_SIZE)}>Show more tracks</button>}
    </div>
  );

  const renderHubGroup = (collection: string, hubs: PublicHub[]) => (
    <div key={collection} className={searchingHubs ? "ucsc-ui relative" : "mb-2 relative"}>
      <h2
        className={searchingHubs ? "ucsc-section sticky z-10" :
          "text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 sticky z-10 bg-white dark:bg-dark-background"}
        style={{
          top: `${searchBarGeometry.height}px`,
        }}
      >
        {searchingHubs && "WashU · "}{collection}
      </h2>
      <div className={searchingHubs ? undefined : "pl-3 border-l border-gray-200 dark:border-dark-secondary"}>
        {hubs.map((hub) => renderHubItem(hub))}
      </div>
    </div>
  );

  const renderInfoModal = () => {
    if (!infoHub) return null;

    const renderField = (val: unknown) => {
      // Project descriptions can end in the public portal's address.
      if (typeof val === "string") {
        const link = val.match(/https:\/\/[^\s]+$/);
        if (link) return (
          <span>
            {val.slice(0, link.index)}
            <a href={link[0]} target="_blank" rel="noopener noreferrer" className="eg-panel-link underline">Project website</a>
          </span>
        );
      }
      if (val === null || val === undefined) return null;
      if (
        typeof val === "string" ||
        typeof val === "number" ||
        typeof val === "boolean"
      ) {
        return <span>{String(val)}</span>;
      }
      if (Array.isArray(val)) {
        return (
          <ul className="list-disc ml-5">
            {val.map((v, i) => (
              <li key={i}>
                {typeof v === "object" ? JSON.stringify(v) : String(v)}
              </li>
            ))}
          </ul>
        );
      }
      if (typeof val === "object") {
        return (
          <div>
            {Object.entries(val).map(([k, v]) => (
              <div key={k}>
                <strong className="mr-1">{k}:</strong>
                <span>
                  {typeof v === "object" ? JSON.stringify(v) : String(v)}
                </span>
              </div>
            ))}
          </div>
        );
      }
      return <span>{String(val)}</span>;
    };

    return (
      <PanelDialog
        title={infoHub.name}
        closeLabel="Close hub details"
        onClose={() => setInfoHub(null)}
      >
        <div className="eg-panel-section">
          {renderField(infoHub.description)}
          {infoHub.collection && (
            <div className="eg-panel-note">Collection: {renderField(infoHub.collection)}</div>
          )}
        </div>
      </PanelDialog>
    );
  };

  const addedTrackUrls = useMemo(() => new Set(
    currentSession?.tracks.map(track => track.url || track.name),
  ), [currentSession]);

  if (customPrimary && assemblies.length === 1 && !hubs.length && !publicTracksPool.length) {
    return <p role="status" className="p-4 text-sm">No public hubs are listed for {genome}. To open a hub by URL, choose Tracks → Remote Tracks → Add Data Hubs.</p>;
  }

  if (unified && currentSession) return (
    <div ref={rootRef}>
      <PublicSearch session={currentSession} query={searchQuery}
        onSearch={query => changeSearch("hubs", query)}
        washu={filtered} renderHub={renderHubItem} ucsc={ucscGenomes.length ? ucsc : undefined}
        loadedCount={results.length} renderLoaded={renderMatches} onAdd={onTracksAdded} />
      {renderInfoModal()}
    </div>
  );

  return (
    <div ref={rootRef} className="px-2 pt-1">
      {!isModalOpen && renderSearchBar()}
      {loaded && !publicTracksPool.length && (
        <p className="py-3 text-sm">No tracks loaded yet. In Hubs, use + to load a WashU hub or Browse to connect a UCSC hub.</p>
      )}
      {searchingTracks && publicTracksPool.length > 0 && renderMatches()}
      {loaded && !searchingTracks && currentSession && publicTracksPool.length > 0 && (
        <>
          {!isModalOpen && <h2 className="mt-2 text-sm font-semibold text-primary dark:text-white">Facet table</h2>}
          <FacetTable
            tracks={publicTracksPool}
            addedTracks={currentSession.tracks}
            onTracksAdded={onTracksAdded}
            publicTrackSets={undefined}
            addedTrackSets={addedTrackUrls}
            addTermToMetaSets={() => {}}
            contentColorSetup={{
              color: "var(--font-color)",
              background: "var(--bg-container-color)",
            }}
            setIsModalOpen={setIsModalOpen}
          />
        </>
      )}

      {!loaded && (
        <>
          {showWashu && Object.entries(groupedHubs).map(([collection, items]) =>
            renderHubGroup(collection, items),
          )}
          {showUcsc && <div className="ucsc-ui"><UcscResults directory={ucsc} inline /></div>}
          {(!showWashu || !filtered.length) && (!showUcsc || (ucsc.ready && !ucsc.count)) && (
            <p className="py-3 text-sm">{searchingHubs
              ? "No matching hubs. Try a project name or use Loaded tracks to search by sample or assay."
              : `No WashU hubs listed for ${genomes.join(", ")}. Type a name to search UCSC hubs.`}</p>
          )}
          {renderInfoModal()}
        </>
      )}
    </div>
  );
}
