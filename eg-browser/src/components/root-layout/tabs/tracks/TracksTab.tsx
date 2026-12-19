import { useMemo } from "react";
import {
  CloudArrowDownIcon,
  DocumentTextIcon,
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
import { selectUcscHubs } from "@/lib/redux/slices/hubSlice";
import UcscDirectory from "./destinations/UcscDirectory";
import UcscTrackPicker from "./destinations/UcscTrackPicker";
import PublicDataHubs from "./destinations/PublicDataHubs";
import TrackFacetTable from "./destinations/TrackFacetTable";
import RemoteTracks from "./destinations/RemoteTracks";
import LocalTracks from "./destinations/LocalTracks";
import LocalTextTracks from "./destinations/LocalTextTracks";
import TrackListUi from "./destinations/TrackListUi";

export default function TracksTab({ panelCounter, onNavigationPathChange }: { panelCounter?: number; onNavigationPathChange?: (path: any) => void }) {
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
        <DescriptiveNavigationLink compact icon={GlobeAltIcon} path="public-data-hubs" title="Public Data Hubs" description="Browse the WashU public track collections for this genome" />
        <DescriptiveNavigationLink compact icon={ServerStackIcon} path="UCSC-hubs" title="UCSC Hubs" description="Browse public UCSC track hubs or connect a hub by URL" />
        <DescriptiveNavigationLink compact icon={TableCellsIcon} path="track-facet-table" title="Track Facet Table" description="Organize and filter tracks using customizable categories and metadata" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={CloudArrowDownIcon} path="remote-tracks" title="Remote Tracks" description="Add a track, WashU JSON hub or UCSC track hub by URL" />
        <DescriptiveNavigationLink compact icon={FolderOpenIcon} path="local-tracks" title="Local Tracks" description="Manage tracks loaded from your local files" />
        <DescriptiveNavigationLink compact icon={DocumentTextIcon} path="local-text-tracks" title="Local Text Tracks" description="Create and edit simple text-based genomic tracks" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={ListBulletIcon} path="track-list" title="Track List" description="View all available tracks in a comprehensive list format" />
        {!!hubs.length && <>
          <div role="separator" className="eg-menu-separator" />
          <h3 className="px-3 py-1 text-xs font-semibold text-gray-500 dark:text-gray-300">Connected UCSC hubs</h3>
          {hubs.map(hub => (
            <DescriptiveNavigationLink key={hub.id} compact icon={GlobeAltIcon} path="choose-tracks"
              params={{ id: hub.id }} title={hub.name + " · " + hub.genome}
              description={hub.preview ? "Metadata only" : hub.tracks.length + " tracks"} />
          ))}
        </>}
      </div>
    </NavigationStack>
  );
}
