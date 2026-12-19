import { useMemo } from "react";
import {
  CloudArrowDownIcon,
  DocumentTextIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  ListBulletIcon,
  RectangleStackIcon,
  TableCellsIcon,
} from "@heroicons/react/24/outline";
import NavigationStack, {
  NavigationDestination,
} from "../../../core-navigation/NavigationStack";
import DescriptiveNavigationLink from "../../../ui/navigation/DescriptiveNavigationLink";
import AnnotationTracks from "./destinations/AnnotationTracks";
import PublicDataHubs from "./destinations/PublicDataHubs";
import TrackFacetTable from "./destinations/TrackFacetTable";
import RemoteTracks from "./destinations/RemoteTracks";
import LocalTracks from "./destinations/LocalTracks";
import LocalTextTracks from "./destinations/LocalTextTracks";
import TrackListUi from "./destinations/TrackListUi";

export default function TracksTab({ panelCounter, onNavigationPathChange }: { panelCounter?: number; onNavigationPathChange?: (path: any) => void }) {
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
        <DescriptiveNavigationLink compact icon={GlobeAltIcon} path="public-data-hubs" title="Public Data Hubs" description="Connect to public genomic data repositories and track collections" />
        <DescriptiveNavigationLink compact icon={TableCellsIcon} path="track-facet-table" title="Track Facet Table" description="Organize and filter tracks using customizable categories and metadata" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={CloudArrowDownIcon} path="remote-tracks" title="Remote Tracks" description="Access and manage tracks from remote servers and databases" />
        <DescriptiveNavigationLink compact icon={FolderOpenIcon} path="local-tracks" title="Local Tracks" description="Manage tracks loaded from your local files" />
        <DescriptiveNavigationLink compact icon={DocumentTextIcon} path="local-text-tracks" title="Local Text Tracks" description="Create and edit simple text-based genomic tracks" />
        <div role="separator" className="eg-menu-separator" />
        <DescriptiveNavigationLink compact icon={ListBulletIcon} path="track-list" title="Track List" description="View all available tracks in a comprehensive list format" />
      </div>
    </NavigationStack>
  );
}
