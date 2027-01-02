import { assemblyButton } from "./assemblyButton";
import { useStore } from "react-redux";
import type { RootState } from "@/lib/redux/createStore";
import { selectCurrentSession, sessionPosition } from "@/lib/sessionPosition";
import { prepareTracks } from "../genome-view/TrackRenderer";
import { beginSessionOpen, sessionGenome } from "@/lib/sessionOpen";
import { HPRC_COLLECTION, siteCatalog } from "@/lib/genomeCatalog";
import { createSession } from "@/lib/redux/slices/browserSlice";
import {
  setExpandNavigationTab,
  setGenomePickerTab,
  setOpenNewCollectionForm,
  selectFocusCollection,
  setFocusCollection,
} from "@/lib/redux/slices/navigationSlice";
import {
  selectCustomCollections,
  selectSelectedCollections,
  setSelectedCollections,
} from "@/lib/redux/slices/settingsSlice";
import { genomeLabel, selectCustomGenomes } from "@/lib/redux/slices/genomeHubSlice";
import {
  ArrowLeftIcon,
  GlobeAltIcon,
  CheckIcon,
  ChevronRightIcon,
  MagnifyingGlassIcon,
} from "@heroicons/react/24/outline";
import { AnimatePresence, motion } from "framer-motion";
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import placeholder from "../../assets/placeholder.png";
import { useAppDispatch, useAppSelector } from "../../lib/redux/hooks";
import {
  allDefaultGenomeCollections,
  PagePortalContext,
  GenomeSerializer,
  type SpeciesInfo,
  type ITrackModel,
} from "wuepgg3-track";

import {
  filterCollections,
  pickerCollections,
  restoreSelection,
  type PickerCollection,
} from "./pickerCollections";

import ExampleProjects from "./ExampleProjects";
import GenArkResults from "./GenArkResults";
import HprcResults from "./HprcResults";

type Selection = {
  key: string;
  id: string;
  local: boolean;
  comparison?: { sample: string; tracks: ITrackModel[] };
};

// Limit the number of React elements for both a hub of many species and a
// single species with thousands of accessions. Search runs before paging.
function ShowMore<T>({ items, limit, unit, render }: {
  items: T[];
  limit: number;
  unit: string;
  render: (item: T) => React.ReactNode;
}) {
  const [visible, setVisible] = useState(limit);
  return (
    <>
      {items.slice(0, visible).map(render)}
      {visible < items.length && (
        <button
          className="col-span-full text-sm text-tint hover:underline py-2"
          onClick={() => setVisible(visible + limit)}
        >
          Show more {unit} ({visible} of {items.length})
        </button>
      )}
    </>
  );
}

type Props = {
  variant?: "root" | "tab";
  showExamples?: boolean;
  focusSession?: React.MutableRefObject<string | null>;
  onClose?: () => void;
  /** When provided, clicking an assembly calls this instead of creating a session */
  onSelectGenome?: (genome: SpeciesInfo, assemblyName: string) => void;
  /** Collection name that is currently active in the parent — shown as non-interactive in the dropdown */
  currentCollection?: string;
};

export default function GenomePicker({
  variant = "tab",
  showExamples = false,
  focusSession,
  onClose,
  onSelectGenome,
  currentCollection,
}: Props) {
  const pagePortal = useContext(PagePortalContext);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const collections = siteCatalog?.collections ?? allDefaultGenomeCollections;
  const customCollections = useAppSelector(selectCustomCollections) ?? {};
  const focusCollection = useAppSelector(selectFocusCollection);
  const savedSelectedCollections = useAppSelector(selectSelectedCollections);
  const customGenomes = useAppSelector(selectCustomGenomes);

  // Only expand the navigation tab in navbar (tab) mode — inlined to avoid a conditional hook call
  useEffect(() => {
    if (variant !== "tab") return;
    dispatch(setExpandNavigationTab(true));
    return () => {
      dispatch(setExpandNavigationTab(false));
    };
  }, [variant, dispatch]);

  const groups = useMemo(() => pickerCollections(
    collections, siteCatalog?.labels, customCollections,
    customGenomes.map(g => ({
      name: genomeLabel(g),
      assemblies: [g.id],
      logoUrl: "",
      color: "white",
    })),
  ), [collections, customCollections, customGenomes]);

  const selectedSetKeys = useMemo(
    () => restoreSelection(groups, savedSelectedCollections ?? [], siteCatalog?.defaultHubId ?? "Tree_of_Life"),
    [groups, savedSelectedCollections],
  );

  // Keep the selection in Redux so the home and navbar pickers agree. The
  // saved uploads group may still be waiting on IndexedDB during startup.
  useEffect(() => {
    if (focusCollection) {
      dispatch(setSelectedCollections(["local:" + focusCollection]));
      dispatch(setFocusCollection(null));
    } else if (savedSelectedCollections?.some(key =>
      key.startsWith("local:") && !customCollections[key.slice(6)]
    )) {
      dispatch(setSelectedCollections([...selectedSetKeys]));
    }
  }, [dispatch, focusCollection, savedSelectedCollections, customCollections, selectedSetKeys]);

  const longestLabel = useMemo(() => {
    const labels = groups.map(group => group.label);
    if (groups.length > 1) labels.push(`${groups.length} Collections`);
    return labels.reduce((a, b) => (b.length > a.length ? b : a), "");
  }, [groups]);

  const [exploring, setExploring] = useState(false);
  const genArk = siteCatalog?.genArk;
  const [searchQuery, setSearchQuery] = useState<string>("");
  const searchRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const keyboardOpen = useRef(false);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    // The portal stays mounted briefly during its exit animation.
    const menu = menuRef.current;
    if (!menu) return;
    menu.inert = !dropdownOpen;
    if (dropdownOpen && keyboardOpen.current) {
      menu.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    }
  }, [dropdownOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: Event) => {
      const path = e.composedPath();
      if (dropdownRef.current && path.includes(dropdownRef.current)) return;
      if (menuRef.current && path.includes(menuRef.current)) return;
      setDropdownOpen(false);
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("focusin", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("focusin", handler);
    };
  }, [dropdownOpen]);

  // React forwards portal key events here. Bridge only the boundaries so
  // Tab still visits the enabled choices in their native order.
  function collectionKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!dropdownOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        dropdownRef.current?.click();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDropdownOpen(false);
      dropdownRef.current?.focus();
      return;
    }
    if (!menuRef.current || !["Tab", "ArrowDown", "ArrowUp"].includes(e.key)) return;
    const buttons = Array.from(menuRef.current.querySelectorAll<HTMLButtonElement>("button:enabled"));
    const index = buttons.indexOf(e.target as HTMLButtonElement);
    if (e.key !== "Tab") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1;
      buttons[next % buttons.length]?.focus();
    } else if (index === -1 && !e.shiftKey) {
      e.preventDefault();
      buttons[0]?.focus();
    } else if (e.shiftKey ? index === 0 : index === buttons.length - 1) {
      e.preventDefault();
      setDropdownOpen(false);
      (e.shiftKey ? dropdownRef : searchRef).current?.focus();
    }
  }

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [selection, setSelection] = useState<Selection | null>(null);
  const [failed, setFailed] = useState<Selection | null>(null);
  const toggleCollection = (key: string) => {
    const next = new Set(selectedSetKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    if (next.size) dispatch(setSelectedCollections([...next]));
    setSelection(null);
    setFailed(null);
  };

  const toggleSection = (key: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // A slower selection must not reopen a session after the user picks another
  // assembly, dismisses the panel or follows a new link.
  useEffect(() => {
    if (!selection) return;
    const { id, local, comparison } = selection;
    prepareTracks();
    const active = beginSessionOpen(store.getState);
    let cancelled = false;
    async function open() {
      const config = local ? null : await sessionGenome(id);
      if (cancelled) return;
      setSelection(null);
      if (!active()) return;
      const uploaded = local ? customGenomes.find(g => g.id === id) : undefined;
      const genome = uploaded
        ? { ...uploaded, customGenome: true }
        : config?.genome ? GenomeSerializer.serialize(config) : null;
      if (!genome) {
        setFailed(selection);
        return;
      }
      // Respect a user who moved away during the lookup.
      const follow = pickerRef.current?.querySelector('button[aria-busy="true"]:focus-visible');
      let action: ReturnType<typeof createSession>;
      if (comparison) {
        const defaults = genome.defaultTracks ?? [];
        const ruler = defaults.find(t => t.type === "ruler");
        const gene = defaults.find(t => ["geneannotation", "refbed", "biggenepred"].includes(t.type?.toLowerCase() ?? ""));
        const current = selectCurrentSession(store.getState());
        const position = current && !current.customGenome && current.genomeId === id && !current.selectedRegionSet
          ? sessionPosition(current) : null;
        action = createSession({
          genome,
          viewRegion: position ?? undefined,
          title: `HPRC · ${comparison.sample} · ${id}`,
          additionalTracks: [...(ruler ? [ruler] : []), ...(gene ? [{ ...gene, options: { ...gene.options, maxRows: 4 } }] : []), ...comparison.tracks],
        });
      } else {
        action = createSession({ genome });
      }
      if (focusSession && follow) focusSession.current = action.payload.id;
      dispatch(action);
      if (variant === "tab") onClose?.();
    }
    void open();
    return () => { cancelled = true; };
  }, [selection]);

  const handlePickAssembly = (group: PickerCollection, genome: SpeciesInfo, id: string) => {
    if (onSelectGenome) return onSelectGenome(genome, id);
    // A personal collection can hold both uploaded assemblies and links
    // to site assemblies. Never substitute a failed site file with an upload.
    const local = group.source === "uploads" ||
      (group.source === "personal" && customGenomes.some(g => g.id === id && genomeLabel(g) === genome.name));
    if (failed?.key !== group.key || failed.id !== id) setFailed(null);
    setSelection({ key: group.key, id, local });
  };

  const filteredCollections = useMemo(
    () => {
      // A quick Tab + Enter must never open a previous query's assembly.
      if (exploring) return [];
      const matches = filterCollections(groups, selectedSetKeys, searchQuery);
      // The picker is multi-select. Keep a selected HPRC collection above
      // the long default collection when both are open.
      if (selectedSetKeys.has(HPRC_COLLECTION)) {
        matches.sort((a, b) => Number(b.key === HPRC_COLLECTION) - Number(a.key === HPRC_COLLECTION));
      }
      return matches;
    },
    [groups, selectedSetKeys, searchQuery, exploring],
  );
  const isMultiCollection = selectedSetKeys.size > 1 ||
    filteredCollections.some(group => !selectedSetKeys.has(group.key));
  const totalFilteredCount = filteredCollections.reduce((n, group) => n + group.genomes.length, 0);

  const resolveUrl = (url?: string | null): string => {
    if (!url) return placeholder;
    if (url.startsWith("http")) return url;
    const base = import.meta?.env?.BASE_URL ?? "/browser/";
    return base + url;
  };

  // Shared collection dropdown (used in both variants)
  const collectionDropdown = (
    <div className="relative" onKeyDown={collectionKeyDown}>
      <button
        ref={dropdownRef}
        aria-expanded={dropdownOpen}
        aria-controls={dropdownOpen ? menuId : undefined}
        onClick={event => {
          if (!dropdownOpen) {
            keyboardOpen.current = event.detail === 0;
            const rect = event.currentTarget.getBoundingClientRect();
            setDropdownPos({ top: rect.bottom + 4, left: rect.left });
          }
          setDropdownOpen((o) => !o);
        }}
        className="flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-dark-surface text-base font-medium focus:outline-none focus:ring-2 focus:ring-tint cursor-pointer"
      >
        {/* Ghost span locks the button width to the longest possible label */}
        <span className="relative max-w-[min(55vw,18rem)] truncate">
          <span aria-hidden="true" className="invisible whitespace-nowrap">
            {longestLabel}
          </span>
          <span className="absolute left-0 top-0 max-w-full truncate">
            {selectedSetKeys.size === 1
              ? groups.find(group => selectedSetKeys.has(group.key))?.label
              : `${selectedSetKeys.size} Collections`}
          </span>
        </span>
        <motion.div
          animate={{ rotate: dropdownOpen ? 90 : 0 }}
          transition={{ duration: 0.2, ease: "easeInOut" }}
        >
          <ChevronRightIcon className="w-4 h-4 text-gray-500" />
        </motion.div>
      </button>

      {createPortal(
        <AnimatePresence>
          {dropdownOpen && (
            <motion.div
              ref={menuRef}
              id={menuId}
              role="group"
              aria-label="Genome collections"
              onPointerDown={event => event.stopPropagation()}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              style={{
                position: "fixed",
                top: dropdownPos.top,
                left: dropdownPos.left,
                maxWidth: `calc(100vw - ${dropdownPos.left + 8}px)`,
                zIndex: 9999,
              }}
              className="max-h-[60vh] overflow-y-auto w-max rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-dark-surface shadow-lg py-1"
            >
              {/* Ghost row locks the menu width to longest label + right-side indicator */}
              <div
                aria-hidden="true"
                className="invisible h-0 overflow-hidden flex items-center justify-between gap-6 px-4 text-sm whitespace-nowrap"
              >
                <span>{longestLabel}</span>
                <CheckIcon className="w-4 h-4 flex-shrink-0" />
              </div>
              {groups.map(({ key, label, source }, i) => {
                const isSelected = selectedSetKeys.has(key);
                const isCurrent = source === "personal" && key === "local:" + (currentCollection ?? "");
                const isBuiltin = source !== "personal";
                const showDivider = !isBuiltin && i > 0 && groups[i - 1].source !== "personal";
                return (
                  <div key={key}>
                    {showDivider && (
                      <div className="my-1 border-t border-gray-200 dark:border-gray-600" />
                    )}
                    <button
                      onClick={() => {
                        if (isCurrent) return;
                        toggleCollection(key);
                      }}
                      aria-pressed={isSelected}
                      disabled={isCurrent}
                      className={`flex items-center justify-between w-full gap-6 px-4 py-2 text-sm ${
                        isCurrent
                          ? "text-tint font-semibold cursor-default"
                          : isBuiltin
                            ? "hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400"
                            : "hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200"
                      }`}
                    >
                      <span className="min-w-0 break-words text-left">{label}</span>
                      {isCurrent ? (
                        <span className="text-xs text-tint opacity-70 font-normal">
                          current
                        </span>
                      ) : isSelected ? (
                        <CheckIcon className="w-4 h-4 text-tint flex-shrink-0" />
                      ) : null}
                    </button>
                  </div>
                );
              })}
              <div className="my-1 border-t border-gray-200 dark:border-gray-600" />
              <button
                onClick={() => {
                  setDropdownOpen(false);
                  dispatch(setOpenNewCollectionForm(true));
                  dispatch(setGenomePickerTab("add"));
                }}
                className="flex items-center w-full gap-2 px-4 py-2 text-sm text-blue-600 dark:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <span className="text-base leading-none">+</span>
                <span>Create New Collection</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        pagePortal ?? document.body,
      )}
    </div>
  );

  const root = variant === "root";
  const renderCard = (group: PickerCollection, genome: SpeciesInfo) => {
    // Embedded pickers stay local until a visitor selects an assembly.
    const logo = pagePortal || (group.source === "hub" && !genome.logoUrl)
      ? null : resolveUrl(genome.logoUrl);
    const key = genome.assemblies[0] ?? genome.name;
    const buttons = (
      <ShowMore
        items={genome.assemblies}
        limit={12}
        unit="assemblies"
        render={id => {
          const opening = selection?.key === group.key && selection.id === id;
          const error = failed?.key === group.key && failed.id === id;
          return (
            <div key={id}>
              <button
                {...assemblyButton(opening, () => handlePickAssembly(group, genome, id))}
                className={root
                  ? "flex w-full text-left items-center gap-2 cursor-pointer rounded-md px-2 py-0.5 hover:bg-blue-100 dark:hover:bg-blue-900 transition-colors"
                  : "w-full text-left text-xs italic px-2 py-1 bg-gray-50 dark:bg-gray-800 hover:bg-blue-50 dark:hover:bg-dark-secondary border border-gray-200 dark:border-gray-600 rounded transition-colors"}
                title={id}
              >
                {root && <ChevronRightIcon className="w-4 h-4 shrink-0" />}
                <span className={root ? "min-w-0 break-words ml-3" : "break-all"}>
                  {opening ? `Opening ${id}…` : id}
                </span>
              </button>
              {error && (
                <div role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">
                  {failed.local
                    ? "This genome could not be loaded. Check your uploaded genomes."
                    : "The genome file is unavailable or invalid."}{" "}
                  <button className="underline" {...assemblyButton(opening, () => handlePickAssembly(group, genome, id))}>
                    {opening ? "Retrying…" : "Retry"}
                  </button>
                </div>
              )}
            </div>
          );
        }}
      />
    );

    if (!root) {
      return (
        <div key={key} className="flex flex-col gap-2 p-2 rounded">
          <div
            className="flex items-center justify-center min-h-9 w-[140px] p-1 rounded-sm bg-center bg-cover text-center break-words outline outline-gray-200 opacity-80 hover:opacity-100"
            style={logo ? {
              backgroundImage: `url(${JSON.stringify(logo)})`,
              color: genome.color || "white",
            } : undefined}
          >
            <i className="leading-tight min-w-0">{genome.name}</i>
          </div>
          {genome.scientificName && <span className="text-xs italic break-words">{genome.scientificName}</span>}
          <div className="flex flex-col gap-2 pt-1 w-[140px]">{buttons}</div>
        </div>
      );
    }
    return (
      <motion.div
        key={key}
        className="species-card dark:bg-dark-surface min-w-0"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
      >
        {logo && (
          <div
            style={{ backgroundImage: `url(${JSON.stringify(logo)})` }}
            className="h-15 w-full bg-cover bg-center"
          />
        )}
        <div className="p-3">
          <h2 className="mb-1 text-lg font-semibold break-words">{genome.name}</h2>
          {genome.scientificName && (
            <p className="-mt-1 mb-2 text-sm italic break-words text-gray-600 dark:text-gray-300">
              {genome.scientificName}
            </p>
          )}
          {buttons}
        </div>
      </motion.div>
    );
  };

  const results = filteredCollections.map(group => {
    const expanded = !isMultiCollection || !collapsedSections.has(group.key);
    return (
      <div key={group.key} className={root ? "mb-6" : "mb-4"}>
        {isMultiCollection && (
          <button
            aria-expanded={expanded}
            onClick={() => toggleSection(group.key)}
            className={root
              ? "flex items-center gap-2 mb-3 w-full text-left font-semibold"
              : "flex items-center gap-1 px-2 pt-2 pb-1 w-full text-left text-xs font-semibold text-gray-500 uppercase tracking-wide"}
          >
            <ChevronRightIcon className={`h-4 w-4 transition-transform ${expanded ? "rotate-90" : ""}`} />
            {group.label}
            <span className="text-xs text-gray-400 ml-1">({group.genomes.length})</span>
          </button>
        )}
        {expanded && group.key === HPRC_COLLECTION && (
          <HprcResults
            key={searchQuery}
            samples={group.genomes}
            selection={selection?.key === group.key ? selection : null}
            failed={failed?.key === group.key ? failed : null}
            onPick={(sample, id) => handlePickAssembly(group, sample, id)}
            onCompare={onSelectGenome ? undefined : (sample, id, tracks) => {
              setFailed(null);
              setSelection({ key: group.key, id, local: false, comparison: { sample, tracks } });
            }}
          />
        )}
        {expanded && group.key !== HPRC_COLLECTION && (
          <div
            className={root ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" : "grid gap-4 p-2"}
            style={root ? undefined : { gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}
          >
            <ShowMore
              key={searchQuery}
              items={group.genomes}
              limit={30}
              unit="genomes"
              render={genome => renderCard(group, genome)}
            />
          </div>
        )}
      </div>
    );
  });

  return (
    <div ref={pickerRef} className={root ? "genome-catalog max-w-5xl mx-auto px-3 pb-5" : "p-2 w-full"}>
      <div className={root
        ? "flex flex-wrap items-center gap-3 my-6"
        : "p-2 border-b border-gray-200 dark:border-gray-600 flex flex-wrap gap-2 items-center"}
      >
        {root && (
          <h1 className="text-xl font-semibold mr-auto">
            {exploring ? "UCSC GenArk" : "Select a genome"}
          </h1>
        )}
        {exploring ? (
          <button className="genark-toggle" onClick={() => {
            setExploring(false);
            setSelection(null);
            setFailed(null);
          }}>
            <ArrowLeftIcon className="w-4 h-4" />
            Collections
          </button>
        ) : collectionDropdown}
        <div className={root ? "relative grow min-w-48 basis-72 sm:max-w-sm" : "relative flex-1 min-w-40"}>
          <input
            ref={searchRef}
            type="search"
            aria-label="Search for a genome"
            placeholder={exploring ? "Species, assembly or accession" : siteCatalog?.hprc ? "Search species, sample or ID" : siteCatalog ? "Search all hubs by species or ID" : "Search for a genome..."}
            className={root
              ? "w-full pl-10 pr-4 py-1.5 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-tint focus:border-transparent"
              : "w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-dark-background text-gray-800 dark:text-dark-primary outline-none focus:border-blue-400"}
            value={searchQuery}
            onChange={e => {
              setSearchQuery(e.target.value);
              setCollapsedSections(new Set());
            }}
            autoFocus={!root}
          />
          {root && (
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
          )}
        </div>
        {genArk && !exploring && (
          <button className="genark-toggle" onClick={() => {
            setExploring(true);
            setDropdownOpen(false);
            setSelection(null);
            setFailed(null);
          }}>
            <GlobeAltIcon className="w-4 h-4" />
            Explore UCSC GenArk
          </button>
        )}
      </div>
      <span className="sr-only" role="status">
        {selection ? `Opening ${selection.id}…` : !exploring && searchQuery.trim() && totalFilteredCount > 0
          ? `${totalFilteredCount} matching ${totalFilteredCount === 1 ? "genome" : "genomes"}`
          : ""}
      </span>
      {root && showExamples && !exploring && !searchQuery.trim() && (
        <ExampleProjects onChoose={() => { setSelection(null); setFailed(null); }} />
      )}
      {exploring && genArk ? (
        <GenArkResults
          source={genArk}
          query={searchQuery}
          opening={selection?.id}
          failed={failed?.id}
          onPick={({ id, name, scientificName }) => {
            if (onSelectGenome) {
              onSelectGenome({ name, scientificName, logoUrl: "", color: "white", assemblies: [id] }, id);
              return;
            }
            if (failed?.id !== id) setFailed(null);
            setSelection({ key: "ucsc:genark", id, local: false });
          }}
        />
      ) : results}
      {!exploring && totalFilteredCount === 0 && (
        <div role="status" className={root ? "text-center mt-16 text-xl text-gray-500" : "p-4 text-center text-sm text-gray-500"}>
          {searchQuery ? `No genomes found matching "${searchQuery}"` : "No genomes found"}
        </div>
      )}
    </div>
  );
}
