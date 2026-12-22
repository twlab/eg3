import type { NavigationDestination } from "@/components/core-navigation/NavigationStack";
import { deferredTab } from "@/components/navbar/deferredTab";

// Share and Tracks open the same export form. Its links to add or remember
// local tracks must work in either panel, without loading them up front.
export const projectDestinations: NavigationDestination[] = [
  {
    path: "save-genome-project",
    component: deferredTab(() => import("./destinations/SaveGenomeProject")),
    options: { title: "Save Genome Project" },
  },
  {
    path: "remember-local-files",
    component: deferredTab(() => import("./destinations/RememberLocalFiles")),
    options: { title: "Remember Local Files" },
  },
  {
    path: "build-gene-track",
    component: deferredTab(() => import("./destinations/GeneTrackBuilder")),
    options: { title: "Build Gene Track" },
  },
  {
    path: "local-tracks",
    component: deferredTab(() => import("./destinations/LocalTracks")),
    options: { title: "Local Tracks" },
  },
  {
    path: "build-data-hub",
    component: deferredTab(() => import("./destinations/DataHubBuilder")),
    options: { title: "Build Data Hub" },
  },
];
