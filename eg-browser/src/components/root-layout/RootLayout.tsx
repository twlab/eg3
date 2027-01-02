import {
  useAppDispatch,
  useAppSelector,
  useUndoRedo,
} from "../../lib/redux/hooks";

import { useStore } from "react-redux";
import type { RootState } from "@/lib/redux/createStore";
import { sessionKey } from "@/lib/rememberedFiles/tracks";
import { sessionComparison } from "@/lib/pangenomeSession";
import { LocalReferenceProvider } from "@/lib/localReferences";
import { MovieProvider } from "@/lib/movieSources";
import GenomePicker from "../genome-picker/GenomePicker";

import TabView from "../ui/tab-view/TabView";
import ImportSession from "../sessions/ImportSession";
import AccountDialog from "../sessions/AccountDialog";
import { getAccount, subscribeAccount } from "@/lib/accountAuth";
import SessionList from "../sessions/SessionList";
import { selectDeletionCount } from "@/lib/redux/sessionDeletion";
import SessionDeletionNotice from "../sessions/SessionDeletionNotice";
import StorageBanner from "../sessions/StorageBanner";
import NoticeBanner from "../ui/NoticeBanner";
import SessionEditToggle from "../sessions/SessionEditToggle";
import ClosePanelButton from "../sessions/ClosePanelButton";

import GenomeView from "../genome-view/GenomeView";
import NavBar from "../navbar/NavBar";
import { deferredTab } from "../navbar/deferredTab";
import Workspace, { type WorkspaceStart } from "../sessions/collaboration/Workspace";
import { LivePresenter } from "./tabs/apps/destinations/GoLive";
import { siteConfig } from "@/lib/siteConfig";
import {
  rememberPangenome,
  selectCurrentSession,
  selectSessionById,
  selectCurrentSessionId,
  setCurrentSession,
  selectSessionCount,
} from "@/lib/redux/slices/browserSlice";

import GoogleAnalytics from "./GoogleAnalytics";
import useBrowserInitialization from "@/lib/hooks/useBrowserInitialization";
import GenomeErrorBoundary from "../genome-view/GenomeErrorBoundary";
import MouseFollowingTooltip from "../ui/tooltip/MouseFollowingTooltip";

import {
  selectDarkTheme,
  setNavBarVisibility,
  setNavigatorVisibility,
  setToolBarVisibility,
  selectIsNavBarVisible,
  selectIsToolBarVisible,
  setDarkTheme,
} from "@/lib/redux/slices/settingsSlice";
import {
  selectNavigationTab,
  setNavigationTab,
  selectNavSearchOpen,
  setNavSearchOpen,
  selectGenomePickerTab,
  setGenomePickerTab,
  setSessionEditMode,
  setSessionListTab,
} from "@/lib/redux/slices/navigationSlice";
import {
  setToggleTool,
  dispatchAction,
  escapeTools,
  resetUtility,
  showNotice,
  selectStorageFull,
} from "@/lib/redux/slices/utilitySlice";
import {
  checkStorageHeadroom,
  pruneSessionsToTarget,
} from "@/lib/redux/thunk/storage";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AssemblyLink } from "@/lib/assemblyLink";

import { motion, AnimatePresence } from "framer-motion";

import {
  ACTION_TOOLS,
  Tool,
} from "wuepgg3-track";

import { resetState } from "@/lib/redux/slices/hubSlice";
import ResizablePanel from "../ui/panel/ResizablePanel";
import { GraphShareContext } from "./GraphShareContext";
import { PortalContext, EscapeHandlerContext } from "wuepgg3-track";
import { useEmbeddedSession } from "@/lib/hooks/useEmbeddedSession";
import { AppProps } from "../../App";
import { shortcutTool } from "./shortcuts";

// Only the standalone Full build defines this flag. Do not include graph
// assets in the Basic mirror or in package builds.
const PangenomePanel = typeof __EG3_GRAPH_PANEL__ !== "undefined" && __EG3_GRAPH_PANEL__
  ? deferredTab(() => import("../pangenome/PangenomePanel")) : null;

const AddCustomGenome = deferredTab(() => import("../genome-hub/AddCustomGenome"));
const OpenHostedAssembly = lazy(() => import("../genome-hub/OpenHostedAssembly"));

export default function RootLayout(props: AppProps & { standalone?: boolean; assemblyLink?: AssemblyLink }) {
  const embedded = !props.standalone;
  const persistent = !embedded || props.storeConfig?.enablePersistence === true;
  const allowPicker = !(props.genomeName || props.tracks || props.viewRegion || props.dataHub || props.dataHubUrl);

  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const escapeHandlerRef = useRef<(() => void) | null>(null);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const sessionCount = useAppSelector(selectSessionCount);
  const deleting = useAppSelector(selectDeletionCount);
  const graphKey = useAppSelector(state => {
    const session = !embedded && selectCurrentSession(state);
    return session ? sessionKey(session) : null;
  });
  const [graphSession, setGraphSession] = useState<{ key: string; link?: string } | null>(null);
  const [shareGraph, setShareGraph] = useState<() => void>();
  const onShareAvailable = useCallback((open?: () => void) => setShareGraph(() => open), []);
  const graphOpen = !!graphKey && graphSession?.key === graphKey;
  const openGraph = useCallback((id: string, link?: string) => {
    const session = selectSessionById(store.getState(), id);
    if (session) setGraphSession({ key: sessionKey(session), link });
  }, [store]);
  const closeGraph = useCallback(() => {
    if (graphKey) dispatch(rememberPangenome({ key: graphKey }));
    setGraphSession(null);
  }, [dispatch, graphKey]);
  const darkTheme = useAppSelector(selectDarkTheme);
  const toolbarVisible = useAppSelector(selectIsToolBarVisible);
  const browserRef = useRef<HTMLDivElement>(null);
  const { clearHistory } = useUndoRedo();
  const signedInAccount = useSyncExternalStore(subscribeAccount, getAccount);
  const account = embedded ? null : signedInAccount;
  const [workspace, setWorkspace] = useState<WorkspaceStart>();
  const [sessionPanel, setSessionPanel] = useState<"local" | "account" | null>(null);
  const navBarRef = useRef<HTMLDivElement>(null);
  // A one-shot request shared by this browser's two assembly pickers.
  const focusSession = useRef<string | null>(null);
  const [navBarHeight, setNavBarHeight] = useState(48);
  const currentTab = useAppSelector(selectNavigationTab);
  const navSearchOpen = useAppSelector(selectNavSearchOpen);
  const genomePickerTab = useAppSelector(selectGenomePickerTab);
  const handlePortalRef = useCallback((el: HTMLDivElement | null) => {
    setPortalContainer(el);
  }, []);
  const year = useMemo(() => new Date().getFullYear(), []);

  // Escape closes the session panel and/or the active nav tab, the search bar,
  // and unselects all toggle tools (drag is unaffected).
  useEffect(() => {
    if (workspace) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const browser = browserRef.current;
      if (embedded && (!browser || !event.composedPath().includes(browser))) return;
      if (event.altKey) {
        if (!sessionId) return;
        const tool = shortcutTool(event);
        if (!tool) return;
        // These two panels are mounted by the toolbar itself.
        if (!toolbarVisible && (tool === Tool.ReorderMany || tool === Tool.highlightMenu)) return;
        event.preventDefault();
        if (ACTION_TOOLS.has(tool)) dispatch(dispatchAction(tool));
        else if (!event.repeat) dispatch(setToggleTool(tool));
        return;
      }
      if (event.key !== "Escape" || event.defaultPrevented) return;
      escapeHandlerRef.current?.();
      if (sessionPanel) setSessionPanel(null);
      if (currentTab !== null) dispatch(setNavigationTab(null));
      if (navSearchOpen) dispatch(setNavSearchOpen(false));
      dispatch(escapeTools());
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sessionPanel, currentTab, navSearchOpen, dispatch, sessionId, embedded, toolbarVisible, workspace]);

  const handleGoHome = () => {
    dispatch(setCurrentSession(null));
  };

  const isNavBarVisible = useAppSelector(selectIsNavBarVisible);

  // Reset state when session is cleared
  useEffect(() => {
    setSessionPanel(null);
    dispatch(resetState());
    dispatch(resetUtility());
    clearHistory();
  }, [sessionId]);

  // Restore once when switching sessions or returning from Collaboration.
  // A fresh comparison link installed by useBrowserInitialization wins.
  useEffect(() => {
    const session = graphKey && !workspace && selectCurrentSession(store.getState());
    const saved = graphKey && session && sessionComparison(session);
    setGraphSession(saved && PangenomePanel ? { key: graphKey } : null);
    if (saved && !PangenomePanel) {
      dispatch(showNotice({ level: "info", message: "This session includes a pangenome comparison. Use the Full browser to see it." }));
    }
  }, [dispatch, graphKey, store, workspace]);

  // Making room when localStorage is full happens here, not in the persist
  // layer: writes fail on a timer, so pruning from there would delete sessions
  // at an arbitrary moment mid-edit. These are the only two moments where it is
  // safe and expected — a session was just added, or the user switched to a
  // different one. (Dismissing the banner is the third, and it prunes itself.)
  const storageFull = useAppSelector(selectStorageFull);
  const lastPruneTrigger = useRef({ count: sessionCount, id: sessionId });
  useEffect(() => {
    if (!persistent) return;
    const previous = lastPruneTrigger.current;
    const sessionAdded = sessionCount > previous.count;
    const sessionSwitched = sessionId !== previous.id;
    lastPruneTrigger.current = { count: sessionCount, id: sessionId };
    if (storageFull && !deleting && (sessionAdded || sessionSwitched)) {
      dispatch(pruneSessionsToTarget());
    }

    // Re-measure the headroom on the same beats, plus on mount. This both
    // raises the early warning when sessions pile up and takes it back down
    // once the user has deleted enough to be comfortable again.
    dispatch(checkStorageHeadroom());
  }, [persistent, storageFull, sessionCount, sessionId, deleting, dispatch]);

  // The banner's only action: show the session list already in multi-select
  // mode, so the user can pick what to delete instead of letting the oldest go.
  const handleOpenSessionsForEditing = () => {
    setSessionPanel(account ? "account" : "local");
    dispatch(setSessionEditMode(true));
  };
  const showNavBar = embedded ? isNavBarVisible : true;

  useEffect(() => {
    if (embedded) {
      if (typeof props.showGenomeNavigator === "boolean") {
        dispatch(setNavigatorVisibility(props.showGenomeNavigator));
      }
      if (typeof props.showNavBar === "boolean") {
        dispatch(setNavBarVisibility(props.showNavBar));
      }
      if (typeof props.showToolBar === "boolean") {
        dispatch(setToolBarVisibility(props.showToolBar));
      }
      if (typeof props.darkMode === "boolean") {
        dispatch(setDarkTheme(props.darkMode));
      }
    }
    // In web mode, ensure defaults are set to true (override any persisted false values)
    else {
      dispatch(setNavigatorVisibility(true));
      dispatch(setNavBarVisibility(true));
      dispatch(setToolBarVisibility(true));
    }
  }, [
    embedded,
    props.showGenomeNavigator,
    props.showNavBar,
    props.showToolBar,

    props.darkMode,
  ]);

  const { openingGenome, keepPreviousSession, reviewLink, closeReview } =
    useBrowserInitialization(embedded, sessionId, persistent, props.assemblyLink, PangenomePanel ? openGraph : undefined);
  const hub = useEmbeddedSession(props, sessionId);

  useEffect(() => {
    const el = navBarRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setNavBarHeight(el.offsetHeight));
    observer.observe(el);
    setNavBarHeight(el.offsetHeight);
    return () => observer.disconnect();
  }, [workspace, openingGenome, reviewLink]);

  if (reviewLink) return (
    <div className="eg-browser h-screen" data-theme={darkTheme ? "dark" : "light"}>
      <Suspense fallback={<p role="status">Opening hosted assembly…</p>}>
        <OpenHostedAssembly link={reviewLink} onClose={closeReview} />
      </Suspense>
    </div>
  );

  if (openingGenome) return (
    <div className="flex items-center justify-center gap-4 p-6 text-sm">
      <span role="status">Opening genome…</span>
      <button type="button" className="underline" onClick={keepPreviousSession}>
        {sessionId ? "Keep previous session" : "Choose another genome"}
      </button>
    </div>
  );
  if (workspace) return <Workspace {...workspace} close={() => setWorkspace(undefined)} />;

  return (
    <EscapeHandlerContext.Provider value={escapeHandlerRef}>
      <LocalReferenceProvider rememberFiles={!embedded}>
      <MovieProvider>
      <GraphShareContext.Provider value={graphOpen ? shareGraph : undefined}>
      <PortalContext.Provider value={portalContainer}>
        <div
          ref={browserRef}
          className={`eg-browser flex flex-col ${embedded ? "" : "h-screen"} ${darkTheme ? "dark" : ""}`}
          data-standalone={!embedded || undefined}
          data-theme={darkTheme ? "dark" : "light"}
          style={{
            position: "relative",
            overflowX: "hidden",
            "--eg-nav-height": `${navBarHeight}px`,
            ...(embedded && { width: props.width, maxWidth: "100%", height: props.height }),
          } as React.CSSProperties}
        >
          {hub.loading && <div role="status" className="px-3 py-1 text-sm">Loading data hub…</div>}
          {hub.error && (
            <div role="alert" className="px-3 py-1 text-sm">
              {hub.error} <button className="btn btn-sm" onClick={hub.retry}>Retry</button>
            </div>
          )}
          {hub.noVisibleTracks && (
            <div role="status" className="px-3 py-1 text-sm">
              No tracks marked for display. Set showOnHubLoad to true in the hub or select tracks in the track table.
            </div>
          )}
          <div className="eg-workspace flex flex-col h-full text-primary dark:text-white bg-secondary dark:bg-dark-secondary ">
            {showNavBar === false ? (
              ""
            ) : (
              <div ref={navBarRef}>
                <LivePresenter enabled={!embedded && siteConfig.goLive} owner={account?.sub}
                  collaborate={start => { dispatch(setNavigationTab(null)); setWorkspace(start); }}>
                  <NavBar
                    focusSession={focusSession}
                    signedIn={Boolean(account)}
                    localPanelOpen={sessionPanel === "local"}
                    onOpenLocal={() => setSessionPanel("local")}
                    onOpenAccount={() => setSessionPanel("account")}
                    onPangenome={!embedded && PangenomePanel && sessionId ? () => {
                      dispatch(setNavigationTab(null));
                      if (graphOpen) closeGraph();
                      else openGraph(sessionId);
                    } : undefined}
                    graphOpen={graphOpen}
                    sessionCount={sessionCount - deleting}
                    isPackageMode={embedded}
                    allowPicker={allowPicker}
                  />
                </LivePresenter>
              </div>
            )}
            {!sessionPanel && <SessionDeletionNotice floating />}
            {!deleting && (
              <StorageBanner
                top={navBarHeight + 12}
                onOpenSessions={handleOpenSessionsForEditing}
              />
            )}
            <NoticeBanner
              top={navBarHeight + 12}
              onReviewSessions={() => {
                dispatch(setSessionListTab("switch"));
                setSessionPanel("local");
              }}
            />

            {sessionPanel && (sessionPanel === "account" || account) && (
              <AccountDialog local={sessionPanel === "local"} account={account} close={() => setSessionPanel(null)} />
            )}
            <AnimatePresence>
              {sessionPanel === "local" && !account ? (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute right-0 h-full z-60"
                  style={{ top: navBarHeight }}
                >
                  <ResizablePanel
                    navigationPath={[]}
                    initialWidth={Math.max(375, window.innerWidth * 0.4)}
                    initialHeight={Math.max(250, window.innerHeight - navBarHeight)}
                    onClose={() => setSessionPanel(null)}
                    title="Sessions"
                    header={false}
                    leading={<SessionEditToggle />}
                    actions={
                      <ClosePanelButton
                        onClick={() => setSessionPanel(null)}
                      />
                    }
                  >
                    <SessionList
                      onSessionClick={(s) => {
                        dispatch(setCurrentSession(s.id));
                        setSessionPanel(null);
                      }}
                      showImportSessionButton
                    />
                  </ResizablePanel>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="eg-main">
              {/* MARK: - Main Content */}

              <div className="flex flex-1 h-full relative">
                {/* MARK: - Genome View */}
                <div
                  className="flex-1 overflow-y-auto relative bg-white dark:bg-dark-background"
                  style={{
                    zIndex: 5,
                  }}
                >
                  {!sessionId && allowPicker ? (
                    <TabView<"picker" | "add" | "import">
                      centerTabs
                      selectedTab={genomePickerTab}
                      onTabChange={(v) => dispatch(setGenomePickerTab(v))}
                      tabs={[
                        {
                          label: "Choose a genome",
                          value: "picker",
                          component: <GenomePicker variant="root" showExamples={!embedded} focusSession={focusSession} />,
                        },
                        {
                          label: "Add custom genome",
                          value: "add",
                          component: <AddCustomGenome />,
                        },
                        {
                          label: "Load a session",
                          value: "import",
                          component: <ImportSession />,
                        },
                      ]}
                    />
                  ) : !sessionId && embedded && !hub.loading && !hub.error ? (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        height: "200px",
                        fontSize: "1.2em",
                      }}
                    >
                      <span
                        role="img"
                        aria-label="cat"
                        style={{ fontSize: "2em", marginBottom: "8px" }}
                      >
                        🐱
                      </span>
                      Need more data to visualize!
                    </div>
                  ) : (
                    ""
                  )}
                  {sessionId && (
                    <GenomeErrorBoundary onGoHome={handleGoHome}>
                      <GenomeView />
                      <div
                        ref={handlePortalRef}
                        style={{
                          position: "absolute",
                          inset: 0,
                          pointerEvents: "none",
                          zIndex: 9000,
                        }}
                      />
                    </GenomeErrorBoundary>
                  )}
                </div>

                {/* <div
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 15,
                pointerEvents: sessionPanelOpen ? "auto" : "none",
                backgroundColor: "rgba(0,0,0,0.3)",
                opacity: sessionPanelOpen ? 1 : 0,
                transition: "opacity 0.3s ease",
              }}
              onClick={() => dispatch(setSessionPanelOpen(false))}
            /> */}
              </div>
            </div>

            {PangenomePanel && graphOpen && !embedded && (
              <div className="eg-graph-dock">
                <PangenomePanel key={graphKey} initialLink={graphSession.link} onClose={closeGraph}
                  onShareAvailable={onShareAvailable} />
              </div>
            )}

            {props.showDisclosure && (
              <footer className="browser-footer flex shrink-0 flex-wrap items-center justify-center gap-x-3 border-t border-gray-200 px-2 py-1 text-center text-xs leading-4 text-gray-600 dark:border-gray-700 dark:text-gray-300">
                <span>© 2018–{year} Washington University in St. Louis.</span>
                <span>
                  All rights reserved.
                  <span aria-hidden="true" className="mx-2">·</span>
                  <span className="footer-detail">Developed by the </span>
                  <a
                    href="http://wang.wustl.edu"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline dark:text-blue-300"
                  >
                    Wang Lab
                  </a>
                  <span aria-hidden="true" className="mx-2">·</span>
                  <a
                    href="https://github.com/twlab/eg3/blob/main/LICENSE.txt"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline dark:text-blue-300"
                  >
                    Terms<span className="footer-detail"> and Conditions</span> of Use
                  </a>
                </span>
              </footer>
            )}
          </div>
          {!embedded && <GoogleAnalytics />}

          <MouseFollowingTooltip />
        </div>
      </PortalContext.Provider>
      </GraphShareContext.Provider>
      </MovieProvider>
      </LocalReferenceProvider>
    </EscapeHandlerContext.Provider>
  );
}
