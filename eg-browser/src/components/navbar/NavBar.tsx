import { projectsFor } from "@/lib/collections";
import { sessionPosition } from "@/lib/sessionPosition";
import SessionControls from "../sessions/SessionControls";
import { accountView, subscribeSessions } from "@/lib/accountSessions";
import { savedView, subscribeViews } from "@/lib/onlineSessions";
import { siteConfig } from "@/lib/siteConfig";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import {
  BrowserSession,
  selectCurrentSession,
  setCurrentSession,
  updateCurrentSession,
} from "@/lib/redux/slices/browserSlice";
import {
  AdjustmentsHorizontalIcon,
  QuestionMarkCircleIcon,
  ShareIcon,
  Squares2X2Icon,
  QueueListIcon,
  SunIcon,
  MoonIcon,
  ArrowLeftIcon,
  MagnifyingGlassIcon,
  Bars3Icon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { AnimatePresence, motion } from "framer-motion";
import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef, useSyncExternalStore } from "react";

import Logo from "../../assets/logo.png";
import useSmallScreen from "../../lib/hooks/useSmallScreen";
import { useAppDispatch, useAppSelector } from "../../lib/redux/hooks";
import { selectUcscHubs } from "../../lib/redux/slices/hubSlice";
import {
  NavigationRoute,
  selectNavigationTab,
  setNavigationTab,
  setSessionPanelOpen,
  setNavSearchOpen,
} from "../../lib/redux/slices/navigationSlice";
import { siteCatalog } from "@/lib/genomeCatalog";
import { getSpeciesInfo } from "wuepgg3-track";
import GenomePicker from "../genome-picker/GenomePicker";
import ResizablePanel from "../ui/panel/ResizablePanel";
import Switch from "../ui/switch/Switch";
import {
  selectDarkTheme,
  setDarkTheme,
} from "@/lib/redux/slices/settingsSlice";
import { version } from "../../../package.json";
import HelpTab from "../root-layout/tabs/HelpTab";
import SettingsTab from "../root-layout/tabs/SettingsTab";
import type { NavigationPath } from "../core-navigation/NavigationStack";
import {
  GenomeSerializer,
  preferredGeneSource,
  scheduleGeneIndex,
  DisplayedRegionModel,
  RegionSet,
} from "wuepgg3-track";
import RegionsPanel from "./RegionsPanel";
import type { GenomeCoordinate } from "wuepgg3-track";
import { deferredTab } from "./deferredTab";

const TracksTab = deferredTab(() => import("../root-layout/tabs/tracks/TracksTab"));
const AppsTab = deferredTab(() => import("../root-layout/tabs/apps/AppsTab"));
const ShareTab = deferredTab(() => import("../root-layout/tabs/ShareTab"));

const menuItems = [
  { tab: "tracks", label: "Tracks", icon: QueueListIcon, color: "#1666b2" },
  { tab: "apps", label: "Apps", icon: Squares2X2Icon, color: "#24774b" },
  { tab: "settings", label: "Settings", icon: AdjustmentsHorizontalIcon, color: "#087285" },
  { tab: "share", label: "Share", icon: ShareIcon, color: "#b63242" },
  { tab: "help", label: "Help", icon: QuestionMarkCircleIcon, color: "#915600" },
] as const;

type NavBarProps = {
  isPackageMode: boolean;
  allowPicker: boolean;
  signedIn: boolean;
  localPanelOpen: boolean;
  onOpenLocal: () => void;
  onOpenAccount: () => void;
  sessionCount: number;
};

export default function NavBar(props: NavBarProps) {
  const navRef = useRef<HTMLDivElement | null>(null);
  const isSmallScreen = useSmallScreen(navRef);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const tabButtonsRef = useRef<HTMLDivElement | null>(null);
  const [tabAnchorLeft, setTabAnchorLeft] = useState<number | null>(null);
  const [tabAnchorTop, setTabAnchorTop] = useState<number | null>(null);

  const dispatch = useAppDispatch();
  const currentTab = useAppSelector(selectNavigationTab);
  const hubCount = useAppSelector(state => selectUcscHubs(state).length);
  const rowHeight = isSmallScreen ? 39 : 33;
  const currentSession: BrowserSession | null = useAppSelector(selectCurrentSession);
  const menuRows = 8 + projectsFor(currentSession).length;
  // Include the connected hubs heading and up to four shortcuts before scrolling.
  const tracksHeight = 66 + menuRows * rowHeight + (hubCount ? 38 + Math.min(hubCount, 4) * rowHeight : 0);

  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const keyboardOpen = useRef(false);
  const [dockedTab, setDockedTab] = useState<NavigationRoute | null>(null);
  const [keepSearch, setKeepSearch] = useState(false);
  const [panelCounter, setPanelCounter] = useState(0);
  const incrementPanelCounter = useCallback(() => {
    setPanelCounter((c) => c + 1);
  }, []);

  const [navigationPath, setNavigationPath] = useState<NavigationPath>([]);
  const handleNavigationPathChange = useCallback((p: NavigationPath) => {
    setNavigationPath(p);
  }, []);

  const { isPackageMode, signedIn, localPanelOpen, onOpenLocal, onOpenAccount } = props;
  const darkTheme = useAppSelector(selectDarkTheme);
  // Dock the working view, never the short list of commands. Changing
  // layout keeps the existing form mounted, including unsaved input.
  const canDock = !isPackageMode && !isSmallScreen && (
    currentTab === "regions" || (currentTab === "tracks" && navigationPath.length > 0)
  );
  const docked = canDock && dockedTab === currentTab;

  useEffect(() => {
    if (!canDock || currentTab !== dockedTab) setDockedTab(null);
  }, [canDock, currentTab, dockedTab]);

  useLayoutEffect(() => {
    const panel = anchorRef.current;
    if (currentTab && keyboardOpen.current) {
      keyboardOpen.current = false;
      if (!panel?.contains(document.activeElement)) {
        panel?.querySelector<HTMLElement>("[data-panel-loading], .eg-menu-row, input:not([disabled]), summary, .eg-panel-content button")
          ?.focus();
      }
    } else if (!currentTab && panel?.contains(document.activeElement)) {
      const trigger = triggerRef.current;
      if (trigger?.isConnected && !trigger.closest(".eg-mobile-menu")) trigger.focus();
      else navRef.current?.querySelector<HTMLElement>('[title="Menu"]')?.focus();
    }
  }, [currentTab]);

  const _genomeConfig = useCurrentGenome();

  // Reset search when switching to mobile so the expanded bar doesn't bleed over
  useEffect(() => {
    setMobileMenuOpen(false);
    if (isSmallScreen) dispatch(setNavSearchOpen(false));
  }, [isSmallScreen, dispatch]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const nav = navRef.current;
      if (!isPackageMode || (nav && event.composedPath().includes(nav))) {
        setMobileMenuOpen(false);
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      window.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [mobileMenuOpen, isPackageMode]);

  const genomeConfig = useMemo(() => {
    return _genomeConfig ? GenomeSerializer.deserialize(_genomeConfig) : null;
  }, [_genomeConfig]);

  // The catalog belongs to the primary genome, independent of which
  // annotations are visible. During a switch the prior genome can linger.
  const preferredIndex = useMemo(() => {
    if (!_genomeConfig || _genomeConfig.id !== currentSession?.genomeId) return;
    return preferredGeneSource(_genomeConfig.annotationTracks, _genomeConfig.name, _genomeConfig.id);
  }, [_genomeConfig, currentSession?.genomeId]);
  useEffect(() => {
    // An embed may show only a local track. Defer remote indexes to explicit searches.
    if (!isPackageMode && preferredIndex) return scheduleGeneIndex(preferredIndex);
  }, [isPackageMode, preferredIndex]);

  useEffect(() => {
    if (!currentSession) {
      setMobileMenuOpen(false);
      dispatch(setNavigationTab(null));
    }
  }, [currentSession]);
  useEffect(() => {
    setNavigationPath([]);
    setKeepSearch(false);
  }, [currentTab]);

  useEffect(() => {
    if (currentTab === null) {
      setTabAnchorLeft(null);
      setTabAnchorTop(null);
    }
  }, [currentTab]);

  const currentDisplayRegionModel = useMemo(() => {
    if (currentSession && genomeConfig) {
      let newViewRegion;
      try {
        const userViewRegion = currentSession?.userViewRegion;
        const selectedRegionSet: any = currentSession?.selectedRegionSet;
        const overrideViewRegion = selectedRegionSet
          ? currentSession.overrideViewRegion
          : sessionPosition(currentSession);
        if (userViewRegion) {
          if (selectedRegionSet) {
            let setNavContext;
            if (typeof selectedRegionSet === "object") {
              const newRegionSet = RegionSet.deserialize(selectedRegionSet);
              setNavContext = newRegionSet.makeNavContext();
            } else {
              setNavContext = selectedRegionSet.makeNavContext();
            }
            setNavContext._isRegionSet = true;

            const contextCoord = setNavContext.parse(
              userViewRegion as GenomeCoordinate,
            );

            return new DisplayedRegionModel(setNavContext, ...contextCoord);
          } else {
            newViewRegion = genomeConfig.navContext.parse(
              userViewRegion as GenomeCoordinate,
            );
          }
        } else if (overrideViewRegion) {
          newViewRegion = genomeConfig.navContext.parse(
            overrideViewRegion as GenomeCoordinate,
          );
        } else {
          newViewRegion = genomeConfig.navContext.parse(
            genomeConfig.defaultRegion,
          );
        }

        if (newViewRegion) {
          return new DisplayedRegionModel(
            genomeConfig.navContext,
            ...newViewRegion,
          );
        }
      } catch (e) {
        return new DisplayedRegionModel(genomeConfig.navContext);
      }
    }
  }, [
    currentSession?.userViewRegion,
    currentSession?.selectedRegionSet,
    currentSession?.overrideViewRegion,
    currentSession?.viewRegion,
    genomeConfig,
  ]);

  const handleNewRegionSelect = useCallback(
    (
      coordinate: GenomeCoordinate | string,
      highlightSearch?: boolean | undefined,
    ) => {
      if (!genomeConfig || !coordinate) return;
      if (highlightSearch && currentSession) {
        let contextCoord: any;
        if (currentSession.selectedRegionSet) {
          let setNavContext: any;
          if (typeof currentSession.selectedRegionSet === "object") {
            const newRegionSet = RegionSet.deserialize(
              currentSession.selectedRegionSet,
            );
            setNavContext = newRegionSet.makeNavContext();
          } else {
            setNavContext = (
              currentSession.selectedRegionSet as RegionSet
            ).makeNavContext();
          }
          contextCoord = setNavContext.parse(coordinate as GenomeCoordinate);
        } else {
          contextCoord = genomeConfig.navContext.parse(coordinate);
        }

        const newHightlight = {
          start: contextCoord.start,
          end: contextCoord.end,
          display: true,
          color: "rgba(0, 123, 255, 0.25)",
          tag: "",
        };
        const tmpHighlight = [...currentSession.highlights, newHightlight];
        dispatch(updateCurrentSession({ highlights: tmpHighlight }));
      }

      dispatch(
        updateCurrentSession({
          viewRegion: coordinate as GenomeCoordinate,
          userViewRegion: coordinate as GenomeCoordinate,
        }),
      );
    },
    [genomeConfig, currentSession, dispatch],
  );

  const openTab = (tab: NavigationRoute, e: React.MouseEvent) => {
    triggerRef.current = e.currentTarget as HTMLElement;
    keyboardOpen.current = e.detail === 0 && currentTab !== tab;
    setMobileMenuOpen(false);
    if (navRef.current) {
      const btnRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const navRect = navRef.current.getBoundingClientRect();
      setTabAnchorLeft(btnRect.left - navRect.left);
      setTabAnchorTop(btnRect.bottom - navRect.top);
    }

    if (currentTab === tab) {
      setTabAnchorLeft(null);
      setTabAnchorTop(null);
      dispatch(setNavigationTab(null));
    } else {
      dispatch(setNavSearchOpen(false));
      dispatch(setNavigationTab(tab));
    }
  };

  const genomeLogoUrl = useMemo(() => {
    if (!_genomeConfig || currentSession?.customGenome) return null;
    const species = getSpeciesInfo(_genomeConfig.id, siteCatalog?.collections);
    return species.name ? species : getSpeciesInfo(_genomeConfig.id);
  }, [_genomeConfig, currentSession?.customGenome]);

  const menus = menuItems.map(({ tab, label, icon: Icon, color }) => {
    if (isPackageMode && tab === "share") return null;
    return (
      <button
        key={tab}
        className="browser-menu-button browser-command shrink-0"
        data-eg-track-controls={tab === "tracks" || tab === "apps" || undefined}
        aria-expanded={currentTab === tab}
        style={{ "--command-color": color } as React.CSSProperties}
        onClick={(event) => openTab(tab, event)}
      >
        <Icon width={17} aria-hidden="true" />
        {label}
      </button>
    );
  });

  const themeSwitch = (
    <Switch
      label="Dark mode"
      checked={darkTheme}
      onChange={(checked) => dispatch(setDarkTheme(checked))}
      checkedIcon={<MoonIcon className="w-4 h-4 text-gray-400" />}
      uncheckedIcon={<SunIcon className="w-4 h-4 text-white" />}
    />
  );
  const accountLinked = useSyncExternalStore(subscribeSessions, () =>
    Boolean(currentSession && accountView(currentSession.id)),
  );
  const guestLinked = useSyncExternalStore(subscribeViews, () =>
    Boolean(currentSession && savedView(currentSession.id)),
  );
  const linked = accountLinked || guestLinked;
  const sessionControls = (
    <SessionControls
      account={signedIn ? "signed-in" : !isPackageMode && siteConfig.accounts ? "guest" : "disabled"}
      currentSession={currentSession}
      linked={linked}
      savedRemotely={Boolean(siteConfig.sessionProvider === "firebase" && currentSession?.bundleId)}
      sessionCount={props.sessionCount}
      localPanelOpen={localPanelOpen}
      onOpenLocal={() => {
        setMobileMenuOpen(false);
        dispatch(setNavigationTab(null));
        onOpenLocal();
      }}
      onOpenAccount={() => {
        setMobileMenuOpen(false);
        dispatch(setNavigationTab(null));
        onOpenAccount();
      }}
    />
  );
  const pair = _genomeConfig && !currentSession?.customGenome
    ? siteCatalog?.hprc?.find(sample => sample.assemblies.includes(_genomeConfig.id))
    : undefined;
  const speciesImage = isPackageMode ? undefined : genomeLogoUrl?.logo;
  const imageUrl = speciesImage?.startsWith("http")
    ? speciesImage
    : import.meta.env.BASE_URL + speciesImage;
  const goHome = () => {
    setMobileMenuOpen(false);
    dispatch(setSessionPanelOpen(false));
    dispatch(setCurrentSession(null));
  };

  return (
    <>
      <div
        ref={navRef}
        className="browser-header relative flex flex-wrap items-center gap-2 border-b border-gray-300 bg-white px-2 py-1 sm:px-4 dark:border-gray-600 dark:bg-dark-secondary"
      >
        {currentSession && props.allowPicker && (
          <button
            onClick={goHome}
            title="Back to genome selection"
            className="hover:text-blue-600"
          >
            <ArrowLeftIcon className="size-5" />
          </button>
        )}
        <button
          className="relative h-8 w-10 shrink-0 disabled:cursor-default"
          title="WashU Epigenome Browser"
          disabled={!currentSession || !props.allowPicker}
          onClick={goHome}
        >
          <img
            src={Logo}
            alt="WashU Epigenome Browser"
            className="h-full w-full object-contain"
          />
          {currentSession && (
            <span className="absolute inset-x-0 top-0 bg-white/70 font-mono text-[10px] leading-none text-red-600 dark:bg-dark-background/70 dark:text-red-300">
              v{version}
            </span>
          )}
        </button>

        {currentSession ? (
          <div
            ref={tabButtonsRef}
            data-collapsed={isSmallScreen}
            className="browser-menus flex min-w-0 flex-1 items-center gap-1.5"
          >
            {_genomeConfig?.name && (
              <button
                disabled={!props.allowPicker}
                title={pair ? `${pair.name} · ${_genomeConfig.id}` : props.allowPicker ? "Choose a genome" : _genomeConfig.name}
                aria-label={`${genomeLogoUrl?.name ?? ""} ${_genomeConfig.id}`.trim()}
                aria-expanded={currentTab === "tab-genome-picker"}
                className="browser-menu-button assembly-button truncate bg-gray-100 dark:bg-gray-700"
                style={
                  speciesImage
                    ? {
                        backgroundImage: 'url("' + imageUrl + '")',
                        backgroundColor: "#384559",
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                        color: genomeLogoUrl?.color || "white",
                        textShadow: "0 1px 3px rgba(0,0,0,.7)",
                      }
                    : undefined
                }
                onClick={(event) => openTab("tab-genome-picker", event)}
              >
                {pair ? `${pair.name} · Hap ${pair.assemblies.indexOf(_genomeConfig.id) + 1}` : <>
                {!isSmallScreen && genomeLogoUrl?.name &&
                  genomeLogoUrl.name.length + _genomeConfig.id.length <= 22 &&
                  `${genomeLogoUrl.name} `}
                <i>{_genomeConfig.id}</i>
                </>}
              </button>
            )}
            {currentDisplayRegionModel && genomeConfig && (
              <button
                className="browser-menu-button region-button flex min-w-0 items-center gap-1 text-white"
                title="Search for a gene, SNP or region"
                aria-expanded={currentTab === "regions"}
                onClick={(event) => openTab("regions", event)}
              >
                <MagnifyingGlassIcon className="size-4 shrink-0" />
                <span className="truncate">
                  {currentDisplayRegionModel.currentRegionAsInput()}
                </span>
              </button>
            )}
            {isSmallScreen ? (
              <button
                type="button"
                className="shrink-0 p-2"
                aria-expanded={mobileMenuOpen}
                onClick={() => {
                  setMobileMenuOpen(!mobileMenuOpen);
                  dispatch(setNavigationTab(null));
                }}
                title="Menu"
              >
                {mobileMenuOpen ? (
                  <XMarkIcon className="size-5" />
                ) : (
                  <Bars3Icon className="size-5" />
                )}
              </button>
            ) : (
              <>
                {menus}
                {themeSwitch}
                {sessionControls}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="mr-auto text-xl sm:text-2xl">
              <span className="font-semibold">WashU</span> Epigenome Browser
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {themeSwitch}
              <a
                className="text-blue-700 hover:underline dark:text-blue-300"
                href="https://epgg.github.io/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Documentation
              </a>
              <a
                className="text-blue-700 hover:underline dark:text-blue-300"
                href="https://epigenomegateway.wustl.edu/browser2022/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open 2022 browser
              </a>
              {sessionControls}
            </div>
          </>
        )}

        <AnimatePresence>
          {currentSession && isSmallScreen && mobileMenuOpen && (
            <motion.div
              className="eg-mobile-menu absolute top-full left-0 right-0 z-50 flex flex-wrap items-center gap-2 border-b border-gray-300 bg-white p-3 shadow-lg dark:bg-dark-background"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {menus}
              {themeSwitch}
              {sessionControls}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Tab content dropdown */}
        <AnimatePresence>
          {currentTab !== null && currentSession !== null && (
            <motion.div
              ref={anchorRef}
              data-eg-track-controls={
                (currentTab === "tracks" && (!navigationPath.length || navigationPath[0].path === "track-list")) ||
                (currentTab === "apps" && (!navigationPath.length || navigationPath[0].path === "screenshot")) ||
                undefined}
              data-docked={docked || undefined}
              className={`eg-menu-anchor absolute ${
                isSmallScreen ? "top-full left-0 right-0" : ""
              } bg-transparent z-50`}
              style={
                !docked && !isSmallScreen && tabAnchorLeft != null && tabAnchorTop != null
                  ? ({
                      left: `${tabAnchorLeft}px`,
                      top: `${tabAnchorTop}px`,
                      right: "auto",
                      pointerEvents: "none",
                    } as any)
                  : ({ pointerEvents: "none" } as any)
              }
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.1 }}
            >
              <ResizablePanel
                key={currentTab}
                title={currentTab === "tab-genome-picker" ? "Choose a genome"
                  : currentTab === "regions" ? "Find a region"
                  : currentTab.charAt(0).toUpperCase() + currentTab.slice(1)}
                docked={docked}
                onDockChange={canDock ? active => setDockedTab(active ? currentTab : null) : undefined}
                onPinChange={currentTab === "regions" ? setKeepSearch : undefined}
                initialWidth={currentTab === "regions" || currentTab === "share" ? 550 : 280}
                initialHeight={currentTab === "regions" || currentTab === "share" ? "auto"
                  : currentTab === "tracks" ? tracksHeight
                  : currentTab === "help" ? 326 : currentTab === "settings" ? 250 : 300}
                onClose={() => dispatch(setNavigationTab(null))}
                onIncrement={incrementPanelCounter}
                navigationPath={navigationPath}
                header={true}
                excludeRefs={tabButtonsRef.current ? [tabButtonsRef] : []}
              >
                {currentTab === "regions" &&
                  currentDisplayRegionModel &&
                  genomeConfig && (
                    <RegionsPanel
                      key={currentSession.id}
                      tracks={currentSession.tracks}
                      genomeId={currentSession.genomeId}
                      customGenome={!!currentSession.customGenome}
                      selectedRegion={currentDisplayRegionModel}
                      onRegionSelected={handleNewRegionSelect}
                      contentColorSetup={{
                        background: darkTheme ? "#1e2a3a" : "#F8FAFC",
                        color: darkTheme ? "#e2e8f0" : "#222",
                      }}
                      genomeConfig={genomeConfig}
                      onClose={() => { if (!keepSearch && !docked) dispatch(setNavigationTab(null)); }}
                    />
                  )}
                {currentTab === "tab-genome-picker" && (
                  <GenomePicker
                    variant="tab"
                    onClose={() => dispatch(setNavigationTab(null))}
                  />
                )}
                {currentTab === "tracks" && (
                  <TracksTab
                    panelCounter={panelCounter}
                    onNavigationPathChange={handleNavigationPathChange}
                  />
                )}
                {currentTab === "apps" && (
                  <AppsTab
                    signedIn={signedIn}
                    panelCounter={panelCounter}
                    onNavigationPathChange={handleNavigationPathChange}
                  />
                )}
                {currentTab === "help" && (
                  <HelpTab
                    panelCounter={panelCounter}
                    onNavigationPathChange={handleNavigationPathChange}
                  />
                )}
                {currentTab === "share" && (
                  <ShareTab
                    genome={_genomeConfig}
                    panelCounter={panelCounter}
                    onNavigationPathChange={handleNavigationPathChange}
                  />
                )}
                {currentTab === "settings" && (
                  <SettingsTab
                    panelCounter={panelCounter}
                    onNavigationPathChange={handleNavigationPathChange}
                  />
                )}
              </ResizablePanel>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
