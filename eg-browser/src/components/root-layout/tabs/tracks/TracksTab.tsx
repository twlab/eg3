import { lazy, Suspense, useMemo } from "react";
import {
  ArchiveBoxArrowDownIcon,
  CloudArrowDownIcon,
  DocumentPlusIcon,
  QueueListIcon,
  CircleStackIcon,
  CubeTransparentIcon,
  DocumentTextIcon,
  ComputerDesktopIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  ListBulletIcon,
  ServerStackIcon,
  RectangleStackIcon,
  TableCellsIcon,
} from "@heroicons/react/24/outline";
import NavigationStack, {
  NavigationDestination,
} from "../../../core-navigation/NavigationStack";
import DescriptiveNavigationLink from "../../../ui/navigation/DescriptiveNavigationLink";
import AnnotationTracks from "./destinations/AnnotationTracks";
import { useAppSelector } from "@/lib/redux/hooks";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { projectsFor } from "@/lib/collections";
import { EncodeTracks, FourDnTracks } from "./destinations/PublicCollection";
import { selectUcscHubs } from "@/lib/redux/slices/hubSlice";
import UcscDirectory from "./destinations/UcscDirectory";
import UcscTrackPicker from "./destinations/UcscTrackPicker";
import PublicDataHubs from "./destinations/PublicDataHubs";
import TrackFacetTable from "./destinations/TrackFacetTable";
import RemoteTracks from "./destinations/RemoteTracks";
import LocalTracks from "./destinations/LocalTracks";
import LocalTextTracks from "./destinations/LocalTextTracks";
import TrackListUi from "./destinations/TrackListUi";

const RememberLocalFiles = lazy(() => import("./destinations/RememberLocalFiles"));

function RememberFiles() {
  return <Suspense fallback={<p role="status">Loading files…</p>}><RememberLocalFiles /></Suspense>;
}

const SaveGenomeProject = lazy(() => import("./destinations/SaveGenomeProject"));

function SaveProject() {
  return <Suspense fallback={<p role="status">Loading project options…</p>}><SaveGenomeProject /></Suspense>;
}

const GeneTrackBuilder = lazy(() => import("./destinations/GeneTrackBuilder"));

const DataHubBuilder = lazy(() => import("./destinations/DataHubBuilder"));

function BuildDataHub({ params }: { params?: Record<string, string> }) {
  return <Suspense fallback={<p role="status">Loading data hub builder…</p>}><DataHubBuilder params={params} /></Suspense>;
}

function BuildGeneTrack() {
  return <Suspense fallback={<p role="status">Loading gene track builder…</p>}><GeneTrackBuilder /></Suspense>;
}

export default function TracksTab({ panelCounter, onNavigationPathChange }: { panelCounter?: number; onNavigationPathChange?: (path: any) => void }) {
  const session = useAppSelector(selectCurrentSession);
  const memory = useRememberedFiles();
  const collections = projectsFor(session);
  const hubs = useAppSelector(selectUcscHubs);
  const destinations: NavigationDestination[] = useMemo(
    () => [
      {
        path: "annotation-tracks",
        component: AnnotationTracks,
        options: {
          title: "Annotation Tracks",
        },
      },
      {
        path: "public-data-hubs",
        component: PublicDataHubs,
        options: {
          title: "Public Data Hubs",
        },
      },
      {
        path: "UCSC-hubs",
        component: UcscDirectory,
        options: { title: "UCSC Hubs" },
      },
      { path: "ENCODE", component: EncodeTracks, options: { title: "ENCODE" } },
      { path: "4DN", component: FourDnTracks, options: { title: "4DN" } },
      {
        path: "choose-tracks",
        component: UcscTrackPicker,
      },
      {
        path: "track-facet-table",
        component: TrackFacetTable,
        options: {
          title: "Track Facet Table",
        },
      },
      {
        path: "remote-tracks",
        component: RemoteTracks,
        options: {
          title: "Remote Tracks",
        },
      },
      {
        path: "build-data-hub",
        component: BuildDataHub,
        options: { title: "Build Data Hub" },
      },
      {
        path: "build-gene-track",
        component: BuildGeneTrack,
        options: { title: "Build Gene Track" },
      },
      {
        path: "save-genome-project",
        component: SaveProject,
        options: { title: "Save Genome Project" },
      },
      {
        path: "remember-local-files",
        component: RememberFiles,
        options: { title: "Remember Local Files" },
      },
      {
        path: "local-tracks",
        component: LocalTracks,
        options: {
          title: "Local Tracks",
        },
      },
      {
        path: "local-text-tracks",
        component: LocalTextTracks,
        options: {
          title: "Local Text Tracks",
        },
      },
      {
        path: "track-list",
        component: TrackListUi,
        options: {
          title: "Track List",
        },
      },
    ],
    []
  );

  return (
    <NavigationStack destinations={destinations} panelCounter={panelCounter} onPathChange={onNavigationPathChange}>
      <div className="flex flex-col">
        <DescriptiveNavigationLink compact icon={RectangleStackIcon} path="annotation-tracks" title="Annotation Tracks" description="View and manage genomic annotation tracks like genes, transcripts, and regulatory elements" />
        <DescriptiveNavigationLink compact icon={GlobeAltIcon} path="public-data-hubs" title="Public Data Hubs" description="Search WashU and UCSC hubs or find tracks in loaded hubs" />
        <DescriptiveNavigationLink compact icon={ServerStackIcon} path="UCSC-hubs" title="UCSC Hubs" description="Browse public UCSC track hubs or connect a hub by URL" />
        {collections.includes("ENCODE") && <DescriptiveNavigationLink compact icon={CircleStackIcon} path="ENCODE" title="ENCODE" description="Find signals, contact maps, peaks and annotations from ENCODE" />}
        {collections.includes("4DN") && <DescriptiveNavigationLink compact icon={CubeTransparentIcon} path="4DN" title="4DN" description="Explore contact maps, compartments, insulation and boundaries from 4D Nucleome" />}
        <DescriptiveNavigationLink compact icon={TableCellsIcon} path="track-facet-table" title="Track Facet Table" description="Organize and filter tracks using customizable categories and metadata" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={CloudArrowDownIcon} path="remote-tracks" title="Remote Tracks" description="Add a track, WashU JSON hub or UCSC track hub by URL" />
        <DescriptiveNavigationLink compact icon={FolderOpenIcon} path="local-tracks" title="Local Tracks" description="Manage tracks loaded from your local files" />
        {memory.enabled && session && (session.customGenome || memory.groups.length > 0 || session.tracks.some(t => t.fileObj || (Array.isArray(t.files) && t.files.length))) &&
          <DescriptiveNavigationLink compact icon={ComputerDesktopIcon} path="remember-local-files" title="Remember Local Files" description="Reopen local tracks and DNA after refreshing this session" />}
        <DescriptiveNavigationLink compact icon={DocumentPlusIcon} path="build-gene-track" title="Build Gene Track" description="Convert GTF or GFF3 into a searchable refBed track" />
        {session?.customGenome && <DescriptiveNavigationLink compact icon={ArchiveBoxArrowDownIcon} path="save-genome-project" title="Save Genome Project" description="Download this assembly and its searchable local gene tracks together" />}
        <DescriptiveNavigationLink compact icon={QueueListIcon} path="build-data-hub" title="Build Data Hub" description="Create a WashU hub from track URLs, a spreadsheet, this view or local files" />
        <DescriptiveNavigationLink compact icon={DocumentTextIcon} path="local-text-tracks" title="Local Text Tracks" description="Create and edit simple text-based genomic tracks" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={ListBulletIcon} path="track-list" title="Track List" description="Search, reorder, remove or restore tracks in this view" />
        {!!hubs.length && <>
          <div role="separator" className="eg-menu-separator" />
          <h3 className="px-3 py-1 text-xs font-semibold text-gray-500 dark:text-gray-300">Connected UCSC hubs</h3>
          {hubs.map(hub => (
            <DescriptiveNavigationLink key={hub.id} compact icon={GlobeAltIcon} path="choose-tracks"
              params={{ id: hub.id }} title={hub.name + " · " + hub.genome}
              description={hub.preview ? "Metadata only" : (hub.source === "custom" ? "Custom · " : "") + hub.tracks.length + " tracks"} />
          ))}
        </>}
      </div>
    </NavigationStack>
  );
}
