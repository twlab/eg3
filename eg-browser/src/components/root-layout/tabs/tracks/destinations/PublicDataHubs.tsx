import { useMemo, useState, useEffect, useRef } from "react";
import _ from "lodash";
import { useStore } from "react-redux";
import type { RootState } from "@/lib/redux/createStore";
import { useHubAssemblies, type PublicHub } from "./useHubAssemblies";

import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  selectCurrentSession,
  selectCurrentSessionId,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";

import FacetTable from "./FacetTable";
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

type HubStatus = { loading?: boolean; error?: string; count?: number };
export default function PublicDataHubs() {
  useExpandedNavigationTab();
  const loadedPublicHub = useAppSelector(selectLoadedPublicHub);
  const publicTracksPool = useAppSelector(selectPublicTracksPool);
  const dispatch = useAppDispatch();
  const currentSession = useAppSelector(selectCurrentSession);
  const [searchQuery, setSearchQuery] = useState("");
  const store = useStore<RootState>();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const [status, setStatus] = useState<Record<string, HubStatus>>({});
  const requests = useRef(new Map<string, AbortController>());
  const [infoHub, setInfoHub] = useState<PublicHub | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<string | null>(null);
  const [showPoolNotice, setShowPoolNotice] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (publicTracksPool.length > 0) {
      setShowPoolNotice(true);
      const t = window.setTimeout(() => setShowPoolNotice(false), 5000);
      return () => window.clearTimeout(t);
    }
  }, [publicTracksPool.length]);

  const assemblies = useHubAssemblies();
  const scope = JSON.stringify(assemblies.map(config => config.id));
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

  const filtered = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return hubs.filter(hub => [hub.name, hub.genome, hub.collection, hub.url, JSON.stringify(hub.description)]
      .some(value => value?.toLowerCase().includes(term)));
  }, [hubs, searchQuery]);
  const groupedHubs = _.groupBy(filtered, "collection");

  const loadHub = async (hub: PublicHub) => {
    const key = hub.url;
    if (requests.current.has(key)) return;
    const controller = new AbortController();
    requests.current.set(key, controller);
    const report = (result: HubStatus) => setStatus(prev => ({ ...prev, [key]: result }));
    report({ loading: true });
    try {
      const raw = await new Json5Fetcher().get(hub.url);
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
      if (defaults.length) dispatch(updateCurrentSession({ tracks: [...session.tracks, ...defaults] }));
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
    return (
      <div key={key} className="py-1 text-primary dark:text-white">
        <div className="flex items-center justify-between gap-2 text-sm">
          <div className="min-w-0 break-words">
            <span className="mr-2 text-gray-500 dark:text-gray-300">{hub.genome}</span>
            {hub.name}
            <button
              className="inline-flex align-middle ml-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800"
              onClick={() => setInfoHub(hub)}
              aria-label={`More info about ${hub.name}`}
            >
              <InformationCircleIcon className="size-4" />
            </button>
          </div>
          <div className="flex items-center flex-shrink-0 gap-2">
            {total != null && <span className="text-xs">{total.toLocaleString()} {total === 1 ? "track" : "tracks"}</span>}
            <button
              className={`size-7 rounded-md flex items-center justify-center ${isLoaded
                ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200"
                : "bg-secondary hover:bg-purple-200 dark:bg-dark-secondary dark:text-dark-primary"}`}
              aria-label={`${isLoaded ? "Loaded" : loading ? "Loading" : "Load"} ${hub.name} for ${hub.genome}`}
              onClick={() => loadHub(hub)}
              disabled={isLoaded || loading}
            >
              {loading ? <span className="size-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
                : isLoaded ? <CheckIcon className="size-4" /> : <PlusIcon className="size-4" />}
            </button>
          </div>
        </div>
        {error && <p className="text-xs text-red-700 dark:text-red-300" role="alert">{error}</p>}
      </div>
    );
  };

  const searchBarGeometry = useElementGeometry();

  const renderSearchBar = () => (
    <div
      ref={searchBarGeometry.ref}
      className="sticky top-0 z-20 bg-white dark:bg-dark-background pb-1"
    >
      <div className="flex items-center gap-3 py-1">
        <input
          type="search"
          aria-label="Search hubs"
          placeholder="Search hubs..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="min-w-0 flex-1 px-3 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 bg-white dark:bg-dark-background text-primary dark:text-white"
        />
        <span className="text-xs text-gray-600 dark:text-gray-300" role="status">
          {filtered.length === hubs.length ? hubs.length : filtered.length + " of " + hubs.length} {hubs.length === 1 ? "hub" : "hubs"}
        </span>
      </div>
      {publicTracksPool.length > 0 && showPoolNotice ? (
        <div className="px-4  flex justify-center">
          <div
            role="button"
            tabIndex={0}
            onClick={() =>
              rootRef.current?.scrollIntoView({ behavior: "smooth" })
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                rootRef.current?.scrollIntoView({ behavior: "smooth" });
              }
            }}
            className="cursor-pointer text-sm rounded-md px-3 py-2 shadow z-30 flex items-center justify-between mx-auto bg-green-200 dark:bg-green-900 text-black dark:text-white"
            aria-live="polite"
          >
            <span>View tracks in the facet table</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowPoolNotice(false);
              }}
              aria-label="Dismiss"
              className="ml-2 "
            >
              <XMarkIcon className="size-4 text-gray-600 dark:text-gray-200" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );

  const renderHubGroup = (collection: string, hubs: PublicHub[]) => (
    <div key={collection} className="mb-2 relative">
      <h2
        className="text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 sticky z-10 bg-white dark:bg-dark-background"
        style={{
          top: `${searchBarGeometry.height}px`,
        }}
      >
        {collection}
      </h2>
      <div className="pl-3 border-l border-gray-200 dark:border-dark-secondary">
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
            <a href={link[0]} target="_blank" rel="noopener noreferrer" className="underline">Project website</a>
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
          <ul className="list-disc ml-5 text-sm">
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
          <div className="text-sm">
            {Object.entries(val).map(([k, v]) => (
              <div key={k} className="flex">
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
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div
          className="absolute inset-0 bg-black/40"
          onClick={() => setInfoHub(null)}
        />
        <div className="relative bg-white dark:bg-dark-background rounded-md p-4 max-w-lg max-h-full overflow-auto break-words mx-4 z-10 shadow-lg">
          <div className="flex justify-between items-start">
            <h3 className="text-lg font-semibold text-primary dark:text-white">
              {infoHub.name}
            </h3>
            <button aria-label="Close hub details" onClick={() => setInfoHub(null)} className="ml-2">
              <XMarkIcon className="size-5 text-gray-600 dark:text-gray-200" />
            </button>
          </div>
          {infoHub.description ? (
            <div className="mt-2 text-sm">
              {renderField(infoHub.description)}
            </div>
          ) : null}
          {infoHub.collection ? (
            <div className="mt-2 text-sm text-gray-500 dark:text-gray-300">
              Collection: {renderField(infoHub.collection)}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const addedTrackUrls = useMemo(() => {
    if (currentSession) {
      return new Set(
        currentSession.tracks.map((track) => track.url || track.name),
      );
    } else {
      return new Set();
    }
  }, [currentSession]);
  function onTracksAdded(tracks: ITrackModel[]) {
    if (currentSession) {
      dispatch(
        updateCurrentSession({
          tracks: [...currentSession.tracks, ...tracks],
        }),
      );
    }
  }

  return (
    <div ref={rootRef} className="px-2 pt-1">
      {currentSession && publicTracksPool.length > 0 ? (
        <div>
          <FacetTable
            tracks={publicTracksPool}
            addedTracks={currentSession!.tracks as ITrackModel[]}
            onTracksAdded={onTracksAdded}
            publicTrackSets={undefined}
            addedTrackSets={addedTrackUrls as Set<string>}
            addTermToMetaSets={() => {}}
            contentColorSetup={{
              color: "var(--font-color)",
              background: "var(--bg-container-color)",
            }}
            setIsModalOpen={setIsModalOpen}
          />
        </div>
      ) : (
        ""
      )}

      {!isModalOpen ? (
        <>
          {renderSearchBar()}
          {filtered.length === 0 && (
            <p className="py-3 text-sm">{hubs.length ? "No hubs match your search." :
              `No public hubs listed for ${assemblies.map(config => config.id).join(", ")}.`}</p>
          )}
          <div>
            {Object.entries(groupedHubs).map(([collection, hubs]) =>
              renderHubGroup(collection, hubs),
            )}
          </div>
          {renderInfoModal()}
        </>
      ) : (
        ""
      )}
    </div>
  );
}
