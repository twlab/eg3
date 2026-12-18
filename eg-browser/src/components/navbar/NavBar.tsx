import AccountButton from "../sessions/AccountButton";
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
  SunIcon,
  MoonIcon,
  ArrowLeftIcon,
  MagnifyingGlassIcon,
  FolderIcon,
  CloudIcon,
  Bars3Icon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { AnimatePresence, motion } from "framer-motion";
import { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from "react";

import Logo from "../../assets/logo.png";
import useSmallScreen from "../../lib/hooks/useSmallScreen";
import { useAppDispatch, useAppSelector } from "../../lib/redux/hooks";
import {
  NavigationRoute,
  selectNavigationTab,
  setNavigationTab,
  setSessionPanelOpen,
  setNavSearchOpen,
} from "../../lib/redux/slices/navigationSlice";
import { getSpeciesInfo } from "wuepgg3-track";
import GenomePicker from "../genome-picker/GenomePicker";
import ResizablePanel from "../ui/panel/ResizablePanel";
import Switch from "../ui/switch/Switch";
import {
  selectDarkTheme,
  setDarkTheme,
} from "@/lib/redux/slices/settingsSlice";
import { version } from "../../../package.json";
import TracksTab from "../root-layout/tabs/tracks/TracksTab";
import AppsTab from "../root-layout/tabs/apps/AppsTab";
import HelpTab from "../root-layout/tabs/HelpTab";
import ShareTab from "../root-layout/tabs/ShareTab";
import SettingsTab from "../root-layout/tabs/SettingsTab";
import type { NavigationPath } from "../core-navigation/NavigationStack";
import {
  GenomeSerializer,
  DisplayedRegionModel,
  RegionSet,
} from "wuepgg3-track";
import RegionsPanel from "./RegionsPanel";
import type { GenomeCoordinate } from "wuepgg3-track";
import SessionToggleButton from "../sessions/SessionToggleButton";

const menuItems = [
  { tab: "tracks", label: "Tracks", icon: "🎹", color: "#076bd4" },
  { tab: "apps", label: "Apps", icon: "🔧", color: "#21833a" },
  { tab: "settings", label: "Settings", icon: "⚙", color: "#087d91" },
  { tab: "share", label: "Share", icon: "📨", color: "#ca3443" },
  { tab: "help", label: "Help", icon: "📖", color: "#ffc107" },
] as const;

type NavBarProps = {
  isPackageMode: boolean;
  leftPanelOpen: boolean;
  setLeftPanelOpen: (open: boolean) => void;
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
  const currentSession: BrowserSession | null =
    useAppSelector(selectCurrentSession);

  const [panelCounter, setPanelCounter] = useState(0);
  const incrementPanelCounter = useCallback(() => {
    setPanelCounter((c) => c + 1);
  }, []);

  const [navigationPath, setNavigationPath] = useState<NavigationPath>([]);
  const handleNavigationPathChange = useCallback((p: NavigationPath) => {
    setNavigationPath(p);
  }, []);

  const { isPackageMode, leftPanelOpen, setLeftPanelOpen } = props;
  const darkTheme = useAppSelector(selectDarkTheme);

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
  useEffect(() => {
    if (!currentSession) {
      setMobileMenuOpen(false);
      dispatch(setNavigationTab(null));
    }
  }, [currentSession]);
  useEffect(() => {
    setNavigationPath([]);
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
        const overrideViewRegion = currentSession?.overrideViewRegion;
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

  const genomeLogoUrl: { name: string; logo: string; color: string } | null =
    _genomeConfig?.name ? getSpeciesInfo(_genomeConfig.name) : null;

  const menus = menuItems.map(({ tab, label, icon, color }) => {
    if (isPackageMode && tab === "share") return null;
    return (
      <button
        key={tab}
        className="browser-menu-button shrink-0"
        aria-expanded={currentTab === tab}
        style={{
          background: color,
          color: tab === "help" ? "#222" : "white",
        }}
        onClick={(event) => openTab(tab, event)}
      >
        <span aria-hidden="true">{icon}</span>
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
  const accountButton = !isPackageMode && siteConfig.accounts && <AccountButton />;
  const guestLinked = useSyncExternalStore(subscribeViews, () =>
    Boolean(currentSession && savedView(currentSession.id)),
  );
  const linked = accountLinked || guestLinked;
  const savedRemotely =
    linked || (siteConfig.sessionProvider === "firebase" && currentSession?.bundleId);
  const sessionsButton = !leftPanelOpen && (
    <button
      className="flex items-center gap-1 rounded px-2 py-1 text-sm hover:bg-gray-100 dark:hover:bg-gray-700"
      title={
        linked
          ? "Online session • Your changes stay local until you save"
          : savedRemotely
            ? "Saved remotely • Manage sessions"
            : "Local session • Save or switch sessions"
      }
      aria-label={
        linked ? "Sessions (online)" : savedRemotely ? "Sessions (saved remotely)" : "Sessions"
      }
      onClick={() => {
        setMobileMenuOpen(false);
        setLeftPanelOpen(true);
      }}
    >
      {savedRemotely ? (
        <CloudIcon className="size-5 shrink-0 text-green-600 dark:text-green-300" />
      ) : (
        <FolderIcon className="size-5 shrink-0" />
      )}
      <span className="max-w-24 truncate xl:max-w-40">
        {currentSession?.title || "Sessions"}
      </span>
    </button>
  );
  const speciesImage = genomeLogoUrl?.logo;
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
        {currentSession && !isPackageMode && (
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
          disabled={!currentSession || isPackageMode}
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
                disabled={isPackageMode}
                title={isPackageMode ? _genomeConfig.name : "Choose a genome"}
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
                {!isSmallScreen && genomeLogoUrl?.name && `${genomeLogoUrl.name} `}
                <i>{_genomeConfig.id}</i>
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
                  {currentDisplayRegionModel.currentRegionAsString()}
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
                {sessionsButton}
                {accountButton}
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
              {accountButton}
              {!leftPanelOpen && (
                <SessionToggleButton
                  open={leftPanelOpen}
                  onClick={() => setLeftPanelOpen(true)}
                  count={props.sessionCount}
                  textContent="Previous sessions"
                />
              )}
            </div>
          </>
        )}

        <AnimatePresence>
          {currentSession && isSmallScreen && mobileMenuOpen && (
            <motion.div
              className="absolute top-full left-0 right-0 z-50 flex flex-wrap items-center gap-2 border-b border-gray-300 bg-white p-3 shadow-lg dark:bg-dark-background"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {menus}
              {themeSwitch}
              {sessionsButton}
              {accountButton}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Tab content dropdown */}
        <AnimatePresence>
          {currentTab !== null && currentSession !== null && (
            <motion.div
              className={`absolute ${
                isSmallScreen ? "top-full left-0 right-0" : ""
              } bg-transparent z-50`}
              style={
                !isSmallScreen && tabAnchorLeft != null && tabAnchorTop != null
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
                title={currentTab || undefined}
                initialWidth={250}
                initialHeight={300}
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
                      selectedRegion={currentDisplayRegionModel}
                      onRegionSelected={handleNewRegionSelect}
                      contentColorSetup={{
                        background: darkTheme ? "#1e2a3a" : "#F8FAFC",
                        color: darkTheme ? "#e2e8f0" : "#222",
                      }}
                      genomeConfig={genomeConfig as any}
                      onClose={() => dispatch(setNavigationTab(null))}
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
                {currentTab === "share" && <ShareTab />}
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
