import { lazy, Suspense, useMemo } from "react";
import {
  BookmarkSquareIcon,
  CameraIcon,
  CalculatorIcon,
  FilmIcon,
  ChartBarIcon,
  CodeBracketIcon,
  MapIcon,
  ShareIcon,
  PresentationChartLineIcon,
  SignalIcon,
} from "@heroicons/react/24/outline";
import NavigationStack, {
  type NavigationDestination,
  type NavigationPath,
} from "../../../core-navigation/NavigationStack";
import DescriptiveNavigationLink from "../../../ui/navigation/DescriptiveNavigationLink";
import { GoLivePanel, useLiveControls } from "./destinations/GoLive";
import Session from "./destinations/Session";
import Screenshot from "./destinations/Screenshot";
import { BASIC } from "wuepgg3-track/src/lib/browserFeatures";
import FetchSequence from "./destinations/FetchSequence";
import RegionSetSelector from "./destinations/region-set/RegionSetSelector";

const Calculations = lazy(() => import("./destinations/TrackCalculations"));

function TrackCalculations() {
  return <Suspense fallback={<p role="status">Loading Track Calculations…</p>}><Calculations /></Suspense>;
}

const PlotApp = lazy(() => import("./destinations/PlotApp"));

function GenePlot() {
  return <Suspense fallback={<p role="status">Loading Gene Plot…</p>}><PlotApp scatter={false} /></Suspense>;
}

function ScatterPlot() {
  return <Suspense fallback={<p role="status">Loading Scatter Plot…</p>}><PlotApp scatter /></Suspense>;
}

const MoviePanel = BASIC ? null : lazy(() => import("./destinations/DynamicRecord"));

function ExportMovie() {
  return MoviePanel && <Suspense fallback={<p>Loading preview…</p>}><MoviePanel /></Suspense>;
}

export default function AppsTab({
  signedIn,
  onPangenome,
  graphOpen,
  panelCounter,
  onNavigationPathChange,
}: {
  signedIn: boolean;
  onPangenome?: () => void;
  graphOpen?: boolean;
  panelCounter?: number;
  onNavigationPathChange?: (path: NavigationPath) => void;
}) {
  const live = useLiveControls();
  const destinations: NavigationDestination[] = useMemo(
    () => [
      {
        path: "region-set-view",
        component: RegionSetSelector,
        options: {
          title: "Region Set View",
        },
      },
      {
        path: "track-calculations",
        component: TrackCalculations,
        options: { title: "Track Calculations" },
      },
      {
        path: "gene-plot",
        component: GenePlot,
        options: {
          title: "Gene Plot",
        },
      },
      {
        path: "scatter-plot",
        component: ScatterPlot,
        options: {
          title: "Scatter Plot",
        },
      },
      {
        path: "session",
        component: Session,
        options: {
          title: "Session",
          tab: true,
        },
     
      },
      {
        path: "go-live",
        component: GoLivePanel,
        options: { title: "Go Live" },
      },
      {
        path: "screenshot",
        component: Screenshot,
        options: {
          title: "Screenshot",
        },
      },
      {
        path: "export-movie",
        component: ExportMovie,
        options: {
          title: "Export Movie",
        },
      },
      {
        path: "fetch-sequence",
        component: FetchSequence,
        options: {
          title: "Fetch Sequence",
        },
      },
    ],
    []
  );

  return (
    <NavigationStack destinations={destinations} panelCounter={panelCounter} onPathChange={onNavigationPathChange}>
      <div className="flex flex-col">
        <DescriptiveNavigationLink compact icon={MapIcon} path="region-set-view" title="Region Set View" description="View and analyze sets of genomic regions" />
        {onPangenome && <DescriptiveNavigationLink compact icon={ShareIcon} onClick={onPangenome}
          title={graphOpen ? "Close Pangenome" : "Pangenome"}
          description="Compare graph haplotypes at the current location" />}
        <DescriptiveNavigationLink compact icon={CalculatorIcon} path="track-calculations" title="Track Calculations" description="Combine signals and download a bedGraph" />
        <DescriptiveNavigationLink compact icon={ChartBarIcon} path="gene-plot" title="Gene Plot" description="Create and customize gene-centric visualizations" />
        <DescriptiveNavigationLink compact icon={PresentationChartLineIcon} path="scatter-plot" title="Scatter Plot" description="Generate scatter plots for genomic data analysis" />
        <div role="separator" className="eg-menu-separator" />
        {!signedIn && (
          <DescriptiveNavigationLink compact icon={BookmarkSquareIcon} path="session" title="Session" description="Manage and share your browser sessions" />
        )}
        {live && (
          <DescriptiveNavigationLink compact icon={SignalIcon} path="go-live" title="Go Live"
            description={live.active ? "Manage your presentation and viewer link" : "Present this view to read-only followers"} />
        )}
        {(!signedIn || live) && <div role="separator" className="eg-menu-separator" />}
        <DescriptiveNavigationLink compact icon={CameraIcon} path="screenshot" title="Screenshot" description="Choose tracks and export a figure as SVG, PDF or high-resolution PNG" />
        {!BASIC && <DescriptiveNavigationLink compact icon={FilmIcon} path="export-movie" title="Export Movie" description="Save a dynamic track as MP4 or animated GIF" />}
        <DescriptiveNavigationLink compact icon={CodeBracketIcon} path="fetch-sequence" title="Fetch Sequence" description="Retrieve and analyze genomic sequences" />
      </div>
    </NavigationStack>
  );
}
