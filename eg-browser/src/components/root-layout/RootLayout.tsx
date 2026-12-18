import {
  useAppDispatch,
  useAppSelector,
  useUndoRedo,
} from "../../lib/redux/hooks";

import GenomePicker from "../genome-picker/GenomePicker";

import TabView from "../ui/tab-view/TabView";
import AddCustomGenome from "../genome-hub/AddCustomGenome";
import ImportSession from "../sessions/ImportSession";
import AccountDialog from "../sessions/AccountDialog";
import { getAccount, subscribeAccount } from "@/lib/accountAuth";
import SessionList from "../sessions/SessionList";
import StorageBanner from "../sessions/StorageBanner";
import NoticeBanner from "../ui/NoticeBanner";
import SessionEditToggle from "../sessions/SessionEditToggle";
import ClosePanelButton from "../sessions/ClosePanelButton";

import GenomeView from "../genome-view/GenomeView";
import NavBar from "../navbar/NavBar";
import Workspace, { type WorkspaceStart } from "../sessions/collaboration/Workspace";
import { LivePresenter } from "./tabs/apps/destinations/GoLive";
import { siteConfig } from "@/lib/siteConfig";
import {
  createSession,
  selectCurrentSessionId,
  setCurrentSession,
  updateCurrentSession,
  selectSessions,
  selectCurrentSession,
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
} from "@/lib/redux/slices/navigationSlice";
import {
  setToggleTool,
  dispatchAction,
  escapeTools,
  resetUtility,
  selectStorageFull,
} from "@/lib/redux/slices/utilitySlice";
import {
  checkStorageHeadroom,
  pruneSessionsToTarget,
} from "@/lib/redux/thunk/storage";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { motion, AnimatePresence } from "framer-motion";

import {
  ACTION_TOOLS,
  Tool,
  getGenomeConfig,
  ITrackModel,
  GenomeCoordinate,
  GenomeSerializer,
  GenomeHubManager,
  IGenome,
} from "wuepgg3-track";

import { resetState } from "@/lib/redux/slices/hubSlice";
import ResizablePanel from "../ui/panel/ResizablePanel";
import { PortalContext, EscapeHandlerContext } from "wuepgg3-track";
import { addCustomGenomeRemote } from "../../lib/redux/thunk/genome-hub";
import { AppProps } from "../../App";
import { shortcutTool } from "./shortcuts";

export default function RootLayout(props: AppProps) {
  useBrowserInitialization();

  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const escapeHandlerRef = useRef<(() => void) | null>(null);
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const sessions = useAppSelector(selectSessions);
  const currentSession = useAppSelector(selectCurrentSession);
  const darkTheme = useAppSelector(selectDarkTheme);
  const toolbarVisible = useAppSelector(selectIsToolBarVisible);
  const browserRef = useRef<HTMLDivElement>(null);
  const embedded = !!(props.genomeName || props.tracks || props.viewRegion);
  const { clearHistory } = useUndoRedo();
  const signedInAccount = useSyncExternalStore(subscribeAccount, getAccount);
  const account = embedded ? null : signedInAccount;
  const [workspace, setWorkspace] = useState<WorkspaceStart>();
  const [sessionPanel, setSessionPanel] = useState<"local" | "account" | null>(null);
  const navBarRef = useRef<HTMLDivElement>(null);
  const [navBarHeight, setNavBarHeight] = useState(48);
  const currentTab = useAppSelector(selectNavigationTab);
  const navSearchOpen = useAppSelector(selectNavSearchOpen);
  const genomePickerTab = useAppSelector(selectGenomePickerTab);
  const initialState = useRef(true);
  const handlePortalRef = useCallback((el: HTMLDivElement | null) => {
    setPortalContainer(el);
  }, []);
  const year = useMemo(() => new Date().getFullYear(), []);
  useEffect(() => {
    const el = navBarRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setNavBarHeight(el.offsetHeight));
    observer.observe(el);
    setNavBarHeight(el.offsetHeight);
    return () => observer.disconnect();
  }, [workspace]);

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
      if (event.key !== "Escape") return;
      escapeHandlerRef.current?.();
      if (sessionPanel) setSessionPanel(null);
      if (currentTab !== null) dispatch(setNavigationTab(null));
      if (navSearchOpen) dispatch(setNavSearchOpen(false));
      dispatch(escapeTools());
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sessionPanel, currentTab, navSearchOpen, dispatch, sessionId, embedded, toolbarVisible, workspace]);

  // Check if running in package mode (props explicitly passed) or web mode
  const isPackageMode =
    (props.genomeName || (props.genomeName && props.chromosomes)) &&
    props.tracks &&
    props.viewRegion;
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

  // Making room when localStorage is full happens here, not in the persist
  // layer: writes fail on a timer, so pruning from there would delete sessions
  // at an arbitrary moment mid-edit. These are the only two moments where it is
  // safe and expected — a session was just added, or the user switched to a
  // different one. (Dismissing the banner is the third, and it prunes itself.)
  const storageFull = useAppSelector(selectStorageFull);
  const sessionCount = sessions.length;
  const lastPruneTrigger = useRef({ count: sessionCount, id: sessionId });
  useEffect(() => {
    const previous = lastPruneTrigger.current;
    const sessionAdded = sessionCount > previous.count;
    const sessionSwitched = sessionId !== previous.id;
    lastPruneTrigger.current = { count: sessionCount, id: sessionId };
    if (storageFull && (sessionAdded || sessionSwitched)) {
      dispatch(pruneSessionsToTarget());
    }

    // Re-measure the headroom on the same beats, plus on mount. This both
    // raises the early warning when sessions pile up and takes it back down
    // once the user has deleted enough to be comfortable again.
    dispatch(checkStorageHeadroom());
  }, [storageFull, sessionCount, sessionId, dispatch]);

  // The banner's only action: show the session list already in multi-select
  // mode, so the user can pick what to delete instead of letting the oldest go.
  const handleOpenSessionsForEditing = () => {
    setSessionPanel(account ? "account" : "local");
    dispatch(setSessionEditMode(true));
  };
  const showNavBar = isPackageMode ? isNavBarVisible : true;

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

  useEffect(() => {
    let viewRegion: any = props.viewRegion;

    if (
      props.viewRegion &&
      typeof props.viewRegion === "object" &&
      !Array.isArray(props.viewRegion)
    ) {
      if (props.viewRegion["genomeCoordinate"]) {
        viewRegion = viewRegion["genomeCoordinate"];
      }
    }

    let curGenomeConfig: any = null;
    if (
      props.chromosomes &&
      props.chromosomes.length > 0 &&
      props.tracks &&
      typeof props.genomeName === "string"
    ) {
      const _newGenomeConfig = {
        id: props.genomeName,
        name: props.genomeName,
        chromosomes: props.chromosomes,
        defaultTracks: props.tracks.map((item: any) => ({
          ...item,
          waitToUpdate: true,
        })),
      };

      dispatch(addCustomGenomeRemote(_newGenomeConfig));
      curGenomeConfig = _newGenomeConfig;
    } else if (typeof props.genomeName === "string") {
      const config = getGenomeConfig(props.genomeName);
      curGenomeConfig = config
        ? GenomeSerializer.serialize(config)
        : GenomeHubManager.getInstance().getGenomeFromCache(props.genomeName);
    }

    if (curGenomeConfig && !sessionId && isPackageMode) {
      dispatch(
        createSession({
          genome: curGenomeConfig as IGenome,

          viewRegion:
            typeof viewRegion !== "string" || viewRegion === null
              ? undefined
              : (viewRegion as GenomeCoordinate),

          additionalTracks: props.tracks ? (props.tracks as ITrackModel[]) : [],
          width:
            props.width !== null && props.width !== undefined
              ? props.width
              : null,
          height:
            props.height !== null && props.height !== undefined
              ? props.height
              : null,
        }),
      );
    } else if (curGenomeConfig && sessionId && isPackageMode) {
      dispatch(
        updateCurrentSession({
          tracks: props.tracks || ([] as ITrackModel[]),
          viewRegion: viewRegion as GenomeCoordinate,
          userViewRegion: viewRegion as GenomeCoordinate,
        }),
      );
    }

    initialState.current = false;
  }, []);

  useEffect(() => {
    if (
      sessionId &&
      props.viewRegion &&
      props.genomeName &&
      props.tracks &&
      isPackageMode &&
      !initialState.current
    ) {
      let viewRegion: any = props.viewRegion;

      if (
        props.viewRegion &&
        typeof props.viewRegion === "object" &&
        !Array.isArray(props.viewRegion)
      ) {
        if (props.viewRegion["genomeCoordinate"]) {
          viewRegion = viewRegion["genomeCoordinate"];
        }
      }

      let curGenomeConfig: any = null;
      if (
        props.chromosomes &&
        props.chromosomes.length > 0 &&
        props.tracks &&
        typeof props.genomeName === "string"
      ) {
        const _newGenomeConfig = {
          id: props.genomeName,
          name: props.genomeName,
          chromosomes: props.chromosomes,
          defaultTracks: props.tracks.map((item: any) => ({
            ...item,
            waitToUpdate: true,
          })),
        };

        dispatch(addCustomGenomeRemote(_newGenomeConfig));
        curGenomeConfig = _newGenomeConfig;
      } else if (typeof props.genomeName === "string") {
        const config = getGenomeConfig(props.genomeName);
        curGenomeConfig = config
          ? GenomeSerializer.serialize(config)
          : GenomeHubManager.getInstance().getGenomeFromCache(props.genomeName);
      }

      if (
        curGenomeConfig &&
        currentSession &&
        viewRegion &&
        props.genomeName &&
        props.tracks
      ) {
        dispatch(
          updateCurrentSession({
            genomeId: props.genomeName,
            tracks:
              props.tracks.map((item: any) => ({
                ...item,
                waitToUpdate: true,
              })) || ([] as ITrackModel[]),
            viewRegion: viewRegion as GenomeCoordinate,
            userViewRegion: viewRegion as GenomeCoordinate,
          }),
        );
      }
    }
  }, [props.genomeName]);

  useEffect(() => {
    if (
      sessionId &&
      props.viewRegion &&
      isPackageMode &&
      !initialState.current
    ) {
      let viewRegion: any = props.viewRegion;

      if (
        props.viewRegion &&
        typeof props.viewRegion === "object" &&
        !Array.isArray(props.viewRegion)
      ) {
        if (props.viewRegion["genomeCoordinate"]) {
          viewRegion = viewRegion["genomeCoordinate"];
        }
      }

      if (currentSession && viewRegion) {
        dispatch(
          updateCurrentSession({
            viewRegion: viewRegion,
            userViewRegion: viewRegion,
          }),
        );
      }
    }
  }, [props.viewRegion]);

  useEffect(() => {
    if (sessionId && props.tracks && isPackageMode && !initialState.current) {
      if (currentSession) {
        dispatch(
          updateCurrentSession({
            tracks: props?.tracks ? props.tracks : [],
          }),
        );
      }
    }
  }, [props.tracks]);

  if (workspace) return <Workspace {...workspace} close={() => setWorkspace(undefined)} />;

  return (
    <EscapeHandlerContext.Provider value={escapeHandlerRef}>
      <PortalContext.Provider value={portalContainer}>
        <div
          ref={browserRef}
          className={`eg-browser h-screen flex flex-col ${darkTheme ? "dark" : ""}`}
          data-theme={darkTheme ? "dark" : "light"}
          style={{ position: "relative", overflowX: "hidden" }}
        >
          {props.showDisclosure === false ? "" : <GoogleAnalytics />}
          <div className="flex flex-col h-full text-primary dark:text-white bg-secondary dark:bg-dark-secondary ">
            {showNavBar === false ? (
              ""
            ) : (
              <div ref={navBarRef}>
                <LivePresenter enabled={!embedded && siteConfig.goLive} owner={account?.sub}
                  collaborate={start => { dispatch(setNavigationTab(null)); setWorkspace(start); }}>
                  <NavBar
                    signedIn={Boolean(account)}
                    localPanelOpen={sessionPanel === "local"}
                    onOpenLocal={() => setSessionPanel("local")}
                    onOpenAccount={() => setSessionPanel("account")}
                    sessionCount={sessionCount}
                    isPackageMode={embedded}
                  />
                </LivePresenter>
              </div>
            )}
            <StorageBanner
              top={navBarHeight + 12}
              onOpenSessions={handleOpenSessionsForEditing}
            />
            <NoticeBanner top={navBarHeight + 12} />

            {sessionPanel && (sessionPanel === "account" || account) && (
              <AccountDialog account={account} close={() => setSessionPanel(null)} />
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

            <div>
              {/* MARK: - Main Content */}

              <div className="flex flex-1 h-full relative">
                {/* MARK: - Genome View */}
                <div
                  className="flex-1 overflow-y-auto relative bg-white dark:bg-dark-background"
                  style={{
                    zIndex: 5,
                  }}
                >
                  {!sessionId && !embedded ? (
                    <TabView<"picker" | "add" | "import">
                      centerTabs
                      selectedTab={genomePickerTab}
                      onTabChange={(v) => dispatch(setGenomePickerTab(v))}
                      tabs={[
                        {
                          label: "CHOOSE A GENOME",
                          value: "picker",
                          component: <GenomePicker variant="root" />,
                        },
                        {
                          label: "ADD CUSTOM GENOME",
                          value: "add",
                          component: <AddCustomGenome />,
                        },
                        {
                          label: "LOAD A SESSION",
                          value: "import",
                          component: <ImportSession />,
                        },
                      ]}
                    />
                  ) : !sessionId && embedded ? (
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

            {props.showDisclosure !== false && (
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
                    href="LICENSE.html"
                    className="text-blue-700 hover:underline dark:text-blue-300"
                  >
                    Terms<span className="footer-detail"> and Conditions</span> of Use
                  </a>
                </span>
              </footer>
            )}
          </div>

          <MouseFollowingTooltip />
        </div>
      </PortalContext.Provider>
    </EscapeHandlerContext.Provider>
  );
}
