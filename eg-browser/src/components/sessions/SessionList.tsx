import { genomeLabel } from "@/lib/redux/slices/genomeHubSlice";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import { copyWithValidatedComparison } from "@/lib/shareableView";
import { siteConfig } from "@/lib/siteConfig";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import {
  BrowserSession,
  selectCurrentSessionId,
  upsertSession,
  updateSession,
  selectCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import { ExclamationTriangleIcon } from "@heroicons/react/16/solid";
import {
  ChevronRightIcon,
  ChevronDownIcon,
  CheckIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useMemo, useEffect, useRef } from "react";
import {
  SessionSortDirection,
  SessionSortPreference,
  selectSessionSortDirection,
  selectSessionSortPreference,
  setSessionSortDirection,
  setSessionSortPreference,
} from "@/lib/redux/slices/settingsSlice";
import {
  selectSessionEditMode,
  selectSessionListTab,
  setSessionEditMode,
  setSessionListTab,
} from "@/lib/redux/slices/navigationSlice";
import { selectVisibleSessions, stageSessionDeletion } from "@/lib/redux/sessionDeletion";
import SessionBackupButton from "./SessionBackupButton";
import SessionDeletionNotice from "./SessionDeletionNotice";
import "./sessions.css";
import EmptyView from "../ui/empty/EmptyView";
import useGenome from "@/lib/hooks/useGenome";
import Button from "../ui/button/Button";
import { generateUUID, GenomeSerializer, RegionSet } from "wuepgg3-track";
import Session from "../root-layout/tabs/apps/destinations/Session";
import SessionEditToggle from "./SessionEditToggle";

import TabView from "@/components/ui/tab-view/TabView";

export default function SessionList({
  onSessionClick,
  deviceOnly = false,
}: {
  deviceOnly?: boolean;
  onSessionClick: (session: BrowserSession) => void;
  showImportSessionButton?: boolean;
}) {
  const dispatch = useAppDispatch();
  const sessions = useAppSelector(selectVisibleSessions);
  const currentSession = useAppSelector(selectCurrentSession);
  const currentSessionId = useAppSelector(selectCurrentSessionId);
  const sortPreference = useAppSelector(selectSessionSortPreference);
  const sortDirection = useAppSelector(selectSessionSortDirection);
  const sessionTab = useAppSelector(selectSessionListTab);
  const setSessionTab = (tab: "edit" | "switch") =>
    dispatch(setSessionListTab(tab));

  const editMode = useAppSelector(selectSessionEditMode);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isConfirmingBulkDelete, setIsConfirmingBulkDelete] = useState(false);

  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) => {
      const difference =
        sortPreference === "updatedAt"
          ? a.updatedAt - b.updatedAt
          : a.createdAt - b.createdAt;
      return sortDirection === "desc" ? -difference : difference;
    });
  }, [sessions, sortPreference, sortDirection]);

  // The session being viewed can't be deleted, so it can't be selected either.
  const selectableIds = useMemo(
    () =>
      sortedSessions
        .filter((session) => session.id !== currentSessionId)
        .map((session) => session.id),
    [sortedSessions, currentSessionId],
  );

  const containerRef = useRef<HTMLDivElement | null>(null);

  // Entering edit mode has to land on the session list. With an active genome
  // the list is tabbed and opens on "Edit Session", which shows the session's
  // settings rather than the sessions themselves.
  useEffect(() => {
    if (editMode) {
      dispatch(setSessionListTab("switch"));
    } else {
      setSelectedIds([]);
      setIsConfirmingBulkDelete(false);
    }
  }, [editMode, dispatch]);

  // Closing the panel unmounts the list; don't leave edit mode armed for the
  // next time it opens.
  useEffect(() => {
    return () => {
      dispatch(setSessionEditMode(false));
    };
  }, [dispatch]);

  // Do not carry a stale id into a later bulk delete.
  useEffect(() => {
    setSelectedIds((previous) => {
      const next = previous.filter((id) =>
        sessions.some((session) => session.id === id),
      );
      return next.length === previous.length ? previous : next;
    });
  }, [sessions]);

  // Same two-step confirm as the single-session delete button.
  useEffect(() => {
    if (!isConfirmingBulkDelete) return;
    const timeoutId = setTimeout(() => setIsConfirmingBulkDelete(false), 3000);
    return () => clearTimeout(timeoutId);
  }, [isConfirmingBulkDelete]);

  const toggleSelected = (id: string) => {
    setIsConfirmingBulkDelete(false);
    setSelectedIds((previous) =>
      previous.includes(id)
        ? previous.filter((selected) => selected !== id)
        : [...previous, id],
    );
  };

  const allSelected =
    selectableIds.length > 0 && selectedIds.length === selectableIds.length;

  const handleToggleSelectAll = () => {
    setIsConfirmingBulkDelete(false);
    setSelectedIds(allSelected ? [] : selectableIds);
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    if (!isConfirmingBulkDelete) {
      setIsConfirmingBulkDelete(true);
      return;
    }
    dispatch(stageSessionDeletion(selectedIds));
    setSelectedIds([]);
    setIsConfirmingBulkDelete(false);
  };

  // A loaded session splits the panel into tabs. Both the headings and the
  // multi-select controls then live inside the tab they belong to — Save/Load
  // names the session you are working on and has nothing to select, while
  // Switch Session heads the list and owns Edit.
  const isTabbed = !deviceOnly && !!currentSession?.genomeId;

  const selectionBar = editMode && selectableIds.length ? (
    <SelectionActionBar
      selectedCount={selectedIds.length}
      allSelected={allSelected}
      isConfirming={isConfirmingBulkDelete}
      onToggleSelectAll={handleToggleSelectAll}
      onDelete={handleBulkDelete}
    />
  ) : null;

  return (
    <div ref={containerRef} className={deviceOnly ? "relative" : "flex flex-col h-full relative"}>
      {!deviceOnly && <SessionDeletionNotice />}
      {!isTabbed && selectionBar ? (
        <div className="px-3 pt-2">{selectionBar}</div>
      ) : null}

      <div
        className={
          isTabbed
            ? "flex-1 min-h-0"
            : deviceOnly
              ? "min-w-0"
              : "flex-1 min-h-0 overflow-y-auto px-3"
        }
      >
        {!isTabbed && (
          <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1 pb-1 pt-1">
            {deviceOnly ? (
              <>
                <SessionEditToggle />
                <span className="mr-auto text-sm">
                  {sessions.length} local {sessions.length === 1 ? "session" : "sessions"}
                </span>
              </>
            ) : (
              <SessionListTitle
                currentSession={null}
                sessionCount={sessions.length}
              />
            )}

            <div className="eg-session-file-actions">
              <SessionBackupButton selectedIds={selectedIds} />
              <SessionBackupButton selectedIds={selectedIds} storage />
              <SessionFilterMenu
                sortPreference={sortPreference}
                sortDirection={sortDirection}
                onSortPreferenceChange={(next) =>
                  dispatch(setSessionSortPreference(next))
                }
                onSortDirectionChange={(next) =>
                  dispatch(setSessionSortDirection(next))
                }
              />
            </div>
          </div>
        )}
        {isTabbed ? (
          <div className="w-full h-full">
            <SessionTabs
              currentSession={currentSession}
              sortedSessions={sortedSessions}
              onSessionClick={onSessionClick}
              sortPreference={sortPreference}
              currentSessionId={currentSessionId}
              tab={sessionTab}
              setTab={setSessionTab}
              selectionMode={editMode}
              selectedIds={selectedIds}
              onToggleSelected={toggleSelected}
              savedTabHeader={
                <div className="eg-session-current">
                  <SessionListTitle
                    currentSession={currentSession}
                    sessionCount={sessions.length}
                  />
                </div>
              }
              switchTabHeader={
                <>
                  <div className="flex items-center gap-3 pt-3 pb-2">
                    <SessionListTitle
                      currentSession={null}
                      sessionCount={sessions.length}
                    />
                    <SessionBackupButton selectedIds={selectedIds} storage />
                  </div>
                  {selectionBar}
                </>
              }
            />
          </div>
        ) : sortedSessions.length === 0 ? (
          <EmptyView
            title="No Sessions Found"
            description="Sessions are stored locally in your browser. Start a session and it will appear here."
          />
        ) : (
          <AnimatePresence initial={false}>
            {sortedSessions.map((session) => (
              <motion.div
                key={session.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.1 }}
                className="mb-1.5 last:mb-0"
              >
                <SessionListItem
                  session={session}
                  onClick={() => onSessionClick(session)}
                  sortPreference={sortPreference}
                  selectionMode={editMode}
                  selectable={session.id !== currentSessionId}
                  selected={selectedIds.includes(session.id)}
                  isCurrent={session.id === currentSessionId}
                  onToggleSelected={() => toggleSelected(session.id)}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}

/**
 * The heading for the session column, at the top of the list it names, instead
 * of riding along inside the close button the way it used to.
 *
 * Pass `currentSession` to name the session being edited; pass null to show the
 * saved-session count instead.
 */
function SessionListTitle({
  currentSession,
  sessionCount,
}: {
  currentSession: BrowserSession | null;
  sessionCount: number;
}) {
  if (currentSession) {
    return (
      <div className="min-w-0">
        <h2 className="flex items-baseline gap-2">
          <span className="eg-panel-note shrink-0">Current session</span>
          <strong className="truncate" title={currentSession.title}>{currentSession.title || "Untitled Session"}</strong>
        </h2>
        {siteConfig.sessionProvider === "firebase" && (
          <p className="text-sm truncate">
            Session Bundle ID:{" "}
            {currentSession.bundleId ? (
              <span className="text-blue-600">{currentSession.bundleId}</span>
            ) : (
              <span className="text-red-600">Not saved remotely</span>
            )}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 min-w-0 text-primary dark:text-dark-primary">
      <h2 className="eg-panel-heading truncate">Previous sessions</h2>
      <span className="eg-session-badge">
        {sessionCount}
      </span>
    </div>
  );
}

/** A small caps heading separating the groups inside the filter menu. */
function FilterMenuLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2 pt-1 pb-0.5 text-xs eg-panel-note">
      {children}
    </div>
  );
}

/**
 * One choice in the filter menu. The tick keeps its space when unselected so
 * every label starts at the same x.
 */
function FilterMenuOption({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className="eg-session-option"
    >
      <CheckIcon
        className={`size-3.5 shrink-0 eg-panel-link ${
          selected ? "opacity-100" : "opacity-0"
        }`}
      />
      {children}
    </button>
  );
}

/**
 * The list's Filter control: which date to order by, and which way round.
 *
 * The menu stays open while you change things, so picking a field and then
 * flipping the order does not mean opening it twice.
 */
function SessionFilterMenu({
  sortPreference,
  sortDirection,
  onSortPreferenceChange,
  onSortDirectionChange,
}: {
  sortPreference: SessionSortPreference;
  sortDirection: SessionSortDirection;
  onSortPreferenceChange: (next: SessionSortPreference) => void;
  onSortDirectionChange: (next: SessionSortDirection) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative shrink-0"
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          setOpen(false);
          menuRef.current?.querySelector("button")?.focus();
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Sort the session list"
        className="eg-action eg-outline"
      >
        Filter
        <ChevronDownIcon
          className={`size-3 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="eg-session-filter absolute right-0 top-full z-20 mt-1 w-44 p-1"
        >
          <FilterMenuLabel>Sort by</FilterMenuLabel>
          <FilterMenuOption
            selected={sortPreference === "updatedAt"}
            onClick={() => onSortPreferenceChange("updatedAt")}
          >
            Date updated
          </FilterMenuOption>
          <FilterMenuOption
            selected={sortPreference === "createdAt"}
            onClick={() => onSortPreferenceChange("createdAt")}
          >
            Date created
          </FilterMenuOption>

          <div className="my-1 border-t border-gray-200 dark:border-gray-700" />

          <FilterMenuLabel>Order</FilterMenuLabel>
          <FilterMenuOption
            selected={sortDirection === "desc"}
            onClick={() => onSortDirectionChange("desc")}
          >
            Newest first
          </FilterMenuOption>
          <FilterMenuOption
            selected={sortDirection === "asc"}
            onClick={() => onSortDirectionChange("asc")}
          >
            Oldest first
          </FilterMenuOption>
        </div>
      )}
    </div>
  );
}

/**
 * The bar that replaces the list's normal controls while multi-select is on:
 * select-all on one side, a two-step delete on the other.
 */
function SelectionActionBar({
  selectedCount,
  allSelected,
  isConfirming,
  onToggleSelectAll,
  onDelete,
}: {
  selectedCount: number;
  allSelected: boolean;
  isConfirming: boolean;
  onToggleSelectAll: () => void;
  onDelete: () => void;
}) {
  const isDisabled = selectedCount === 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
      <button
        type="button"
        onClick={onToggleSelectAll}
        className="eg-panel-link"
      >
        {allSelected ? "Deselect All" : "Select All"}
      </button>

      <button
        type="button"
        onClick={onDelete}
        disabled={isDisabled}
        className={"eg-action eg-session-danger" + (isConfirming ? " is-confirming" : " eg-outline")}
      >
        {isConfirming ? (
          <ExclamationTriangleIcon className="w-4 h-4" />
        ) : (
          <TrashIcon className="w-4 h-4" />
        )}
        {isConfirming
          ? `Confirm delete (${selectedCount})`
          : `Delete (${selectedCount})`}
      </button>
    </div>
  );
}

/** A micro-label over its value, sized to sit under the compact card row. */
function DetailField({
  label,
  value,
  wrap = false,
}: {
  label: string;
  value: React.ReactNode;
  wrap?: boolean;
}) {
  return (
    <div className="flex flex-col min-w-0">
      <span className="text-xs eg-panel-note">
        {label}
      </span>
      <span
        className={
          wrap ? "text-xs whitespace-normal break-words" : "text-xs truncate"
        }
      >
        {value}
      </span>
    </div>
  );
}

/**
 * A short, readable age — "just now", "5 min ago", "yesterday", "3 days ago" —
 * falling back to a plain date past a week, where an exact age stops being the
 * useful thing. `formatDate` still gives the precise timestamp for tooltips.
 *
 * Lower case because it always follows "Updated" or "Created" in the card row.
 */
function formatRelativeTime(value: string | number | Date) {
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return "";

  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  // Clock skew can put `then` slightly in the future; that lands in "Just now".
  const elapsed = Date.now() - then;

  if (elapsed < minute) return "just now";
  if (elapsed < hour) return `${Math.floor(elapsed / minute)} min ago`;
  if (elapsed < day) return `${Math.floor(elapsed / hour)} hr ago`;
  if (elapsed < 7 * day) {
    const days = Math.floor(elapsed / day);
    return days === 1 ? "yesterday" : `${days} days ago`;
  }

  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDate(value: string | number | Date) {
  const d = new Date(value);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SessionListItem({
  session,
  onClick,
  sortPreference,
  selectionMode = false,
  selectable = false,
  selected = false,
  isCurrent = false,
  onToggleSelected,
}: {
  session: BrowserSession;
  onClick: () => void;
  sortPreference: "createdAt" | "updatedAt";
  selectionMode?: boolean;
  selectable?: boolean;
  selected?: boolean;
  /** This is the session already loaded: marked, and not switchable to. */
  isCurrent?: boolean;
  onToggleSelected?: () => void;
}) {
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [draft, setDraft] = useState<string | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  // Explicit disclosure keeps the actions accessible on touch screens.
  const [showDetails, setShowDetails] = useState<boolean | null>(null);
  useEffect(() => {
    if (selectionMode) {
      setDraft(null);
      setShowDetails(null);
    }
  }, [selectionMode]);
  const dispatch = useAppDispatch();
  const { genome: _genomeConfig, error } = useGenome(session.genomeId, session.customGenome ?? false);

  // While selecting, a click picks the row rather than opening it, so the
  // detail panel would only be in the way.
  const isExpanded = (showDetails ?? (isHovered || hasFocus)) && !selectionMode && draft === null;
  const title = session.title || "Untitled Session";
  const position = session.selectedRegionSet
    ? session.userViewRegion ?? session.viewRegion
    : sessionPosition(session);
  const locus = sessionRegionLabel(position);

  const handleCopyBundleId = async () => {
    const id = session && session.bundleId ? session.bundleId : "";
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch (e) {
      console.error("Failed to copy bundle ID", e);
    }
  };

  const handleExport = (event: React.MouseEvent) => {
    event.stopPropagation();
    const filename = session.title
      ? `${session.title}.json`
      : `genome_${_genomeConfig?.name ?? session.genomeId}.json`;

    // Use the downloaded row's coordinates even when a different assembly
    // is open. An inactive site assembly can be exported without fetching it.
    let viewInterval;
    if (_genomeConfig) {
      const config = GenomeSerializer.deserialize(_genomeConfig);
      const context = session.selectedRegionSet
        ? RegionSet.deserialize(session.selectedRegionSet).makeNavContext()
        : config.navContext;
      viewInterval = context.parse(position ?? config.defaultRegion);
    }
    const sessionData = JSON.stringify({
      ...copyWithValidatedComparison(session),
      // Never export positions or tagged highlights from other views.
      regionSetMemory: undefined,
      genomeName: session.genomeId,
      viewRegion: position,
      viewInterval,
      bundleId: siteConfig.sessionProvider === "firebase" ? session.bundleId : null,
    }, null, 2);
    const blob = new Blob([sessionData], { type: "application/json" });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();

    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDuplicate = (event: React.MouseEvent) => {
    event.stopPropagation();

    const newSession = {
      ...copyWithValidatedComparison(session),
      bundleId: siteConfig.sessionProvider === "firebase" ? session.bundleId : null,
      id: generateUUID(),
    };

    dispatch(upsertSession(newSession));
  };

  const finishRename = () => {
    setDraft(null);
    renameButton.current?.focus();
  };

  if (error) {
    return (
      <div className="flex flex-col bg-secondary dark:bg-dark-secondary px-3 py-2 rounded-lg overflow-hidden">
        <h3 className="text-sm font-medium">Genome ID: {session.genomeId}</h3>
        <p className="text-xs">Error loading genome: {error.message}</p>
      </div>
    );
  }

  // Selecting picks the row; otherwise the row opens its session — except for
  // the session already loaded, where there is nothing to switch to.
  const isClickable = selectionMode ? selectable : !isCurrent;

  const sortedDate =
    sortPreference === "updatedAt" ? session.updatedAt : session.createdAt;
  const trackCount = session.tracks ? session.tracks.length : 0;

  const handleRowClick = () => {
    if (draft !== null) return;
    if (selectionMode) {
      if (selectable) onToggleSelected?.();
      return;
    }
    if (isCurrent) return;
    onClick();
  };

  return (
    <div
      onClick={handleRowClick}
      onPointerEnter={event => setIsHovered(event.pointerType === "mouse")}
      onPointerLeave={() => {
        setIsHovered(false);
        if (showDetails === false) setShowDetails(null);
      }}
      onFocus={event => setHasFocus(event.target.matches(":focus-visible"))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasFocus(false);
      }}
      className="eg-session-row"
      data-current={isCurrent}
      data-selected={selected}
      data-clickable={isClickable && draft === null}
    >
      <div className="flex items-center gap-2">
        {selectionMode &&
          (selectable ? (
            <input
              type="checkbox"
              aria-label={"Select " + title}
              checked={selected}
              onClick={event => event.stopPropagation()}
              onChange={onToggleSelected}
            />
          ) : (
            // Keeps the current session's text aligned with the rest, and says
            // why it has no checkbox.
            <div
              className="shrink-0 size-5"
              title="The session you're viewing can't be deleted"
            />
          ))}

        {/* Everything the eye needs stacked into two tight lines, using the
            width that was going spare rather than four lines of height. */}
        <div className="@container flex flex-col min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            {isClickable && draft === null && !selectionMode ? (
              <button type="button" className="truncate text-left font-semibold eg-panel-link"
                aria-label={"Open " + title} title={title}>
                {title}
              </button>
            ) : (
              <h3 className="font-semibold truncate" title={title}>{title}</h3>
            )}
            {isCurrent && <span className="eg-session-badge">Current</span>}
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 @sm:flex @sm:items-center @sm:gap-1.5 min-w-0 text-xs eg-panel-note">
            {/* Exact timestamp stays a hover away, so the line can stay short. */}
            <span
              className="min-w-0 truncate @sm:shrink-0 @sm:whitespace-nowrap"
              title={formatDate(sortedDate)}
            >
              {sortPreference === "updatedAt" ? "Updated" : "Created"}{" "}
              {formatRelativeTime(sortedDate)}
            </span>
            <span aria-hidden="true" className="hidden @sm:inline">
              ·
            </span>
            <span className="min-w-0 truncate @sm:shrink-0 @sm:whitespace-nowrap">
              {trackCount} {trackCount === 1 ? "track" : "tracks"}
            </span>
            <span aria-hidden="true" className="hidden @sm:inline">
              ·
            </span>
            <span className="min-w-0 truncate col-span-2" title={locus}>
              <span>{_genomeConfig ? genomeLabel(_genomeConfig) : session.genomeId}</span>
              {position && <span className="ml-1.5 tabular-nums">{locus}</span>}
            </span>
            {siteConfig.sessionProvider === "firebase" && (
              <>
                <span aria-hidden="true" className="hidden @sm:inline">
                  ·
                </span>
                {session.bundleId ? (
                  <button
                    type="button"
                    className="min-w-0 truncate eg-panel-link"
                    onClick={event => {
                      event.stopPropagation();
                      void handleCopyBundleId();
                    }}
                    title="Click to copy bundle ID"
                  >
                    {copiedId ? "Copied" : session.bundleId}
                  </button>
                ) : (
                  <span className="min-w-0 truncate text-red-600 @sm:shrink-0">
                    Not saved remotely
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {!selectionMode && (
          <div className="flex items-center shrink-0">
            <button
              ref={renameButton}
              type="button"
              className="eg-panel-link px-1 py-1"
              aria-label={"Rename " + title}
              aria-expanded={draft !== null}
              onClick={event => {
                event.stopPropagation();
                setDraft(draft === null ? session.title || "" : null);
              }}
            >
              Rename
            </button>
            <button type="button" className="eg-panel-icon" aria-label={"Details for " + title}
              aria-expanded={isExpanded} disabled={draft !== null}
              onClick={event => {
                event.stopPropagation();
                setShowDetails(!isExpanded);
              }}>
              <ChevronRightIcon width={16} aria-hidden="true" className={isExpanded ? "rotate-90" : ""} />
            </button>
          </div>
        )}
      </div>

      {draft !== null && !selectionMode && (
        <form className="eg-session-rename" onClick={event => event.stopPropagation()}
          onKeyDown={event => {
            if (event.key === "Escape") {
              event.stopPropagation();
              event.preventDefault();
              finishRename();
            }
          }}
          onSubmit={event => {
            event.preventDefault();
            dispatch(updateSession({ id: session.id, changes: { title: draft.trim() } }));
            finishRename();
          }}>
          <input autoFocus aria-label="Session name" value={draft} placeholder="Untitled Session"
            onFocus={event => event.target.select()} onChange={event => setDraft(event.target.value)} />
          <button type="submit" className="eg-action">Save</button>
          <button type="button" className="eg-action eg-outline" onClick={finishRename}>Cancel</button>
        </form>
      )}

      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{
          opacity: isExpanded ? 1 : 0,
          height: isExpanded ? "auto" : 0,
          marginTop: isExpanded ? "0.75rem" : 0,
        }}
        transition={{ duration: 0.2 }}
        inert={!isExpanded}
        className="overflow-hidden"
      >
        <div className="eg-session-details">
          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            <DetailField
              label="View region"
              value={locus}
              wrap
            />
            <DetailField
              label="Highlights"
              value={session.highlights ? session.highlights.length : 0}
            />
          </div>
          <div className="flex flex-row flex-wrap items-center gap-1.5">
            <Button
              backgroundColor="tint"
              onClick={handleExport}
            >
              Download
            </Button>
            <Button
              outlined
              onClick={handleDuplicate}
            >
              Duplicate
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function SessionTabs({
  sortedSessions,
  onSessionClick,
  sortPreference,
  currentSessionId,
  tab,
  setTab,
  selectionMode,
  selectedIds,
  onToggleSelected,
  savedTabHeader,
  switchTabHeader,
}: {
  currentSession: BrowserSession;
  sortedSessions: BrowserSession[];
  onSessionClick: (s: BrowserSession) => void;
  sortPreference: "createdAt" | "updatedAt";
  currentSessionId: string | null;
  tab: "edit" | "switch";
  setTab: (t: "edit" | "switch") => void;
  selectionMode: boolean;
  selectedIds: string[];
  onToggleSelected: (id: string) => void;
  /** Heading rendered under the tab bar, inside the Save/Load tab. */
  savedTabHeader?: React.ReactNode;
  /** Heading and multi-select controls, inside the Switch Session tab. */
  switchTabHeader?: React.ReactNode;
}) {
  return (
    <div className="w-full h-full">
      <TabView
        className="h-full"
        selectedTab={tab}
        onTabChange={setTab}
        trailing={<SessionBackupButton selectedIds={selectedIds} />}
        tabs={[
          {
            label: "Save/Load Session",
            value: "edit" as const,
            component: (
              <div className="w-full h-full overflow-y-auto">
                {savedTabHeader}
                <Session tab={false} />
              </div>
            ),
          },

          {
            label: "Switch Session",
            value: "switch" as const,
            component: (
              <div className="h-full overflow-y-auto px-3 pb-3">
                {switchTabHeader}
                <AnimatePresence initial={false}>
                  {sortedSessions.map((session) => (
                    <motion.div
                      key={session.id}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.1 }}
                      className="mb-1.5 last:mb-0"
                    >
                      <SessionListItem
                        session={session}
                        onClick={() => onSessionClick(session)}
                        sortPreference={sortPreference}
                        selectionMode={selectionMode}
                        selectable={session.id !== currentSessionId}
                        selected={selectedIds.includes(session.id)}
                        isCurrent={session.id === currentSessionId}
                        onToggleSelected={() => onToggleSelected(session.id)}
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
