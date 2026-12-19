import type { ComponentType } from "react";
import type { Track } from "./api.js";

export interface SessionData {
  title: string | null;
  genomeName: string;
  viewRegion: string | null;
  userViewRegion: string | null;
  tracks: Track[];
}

export interface AppProps {
  genomeName?: string;
  viewRegion?: string | { genomeCoordinate: string } | null;
  tracks?: Track[];
  dataHub?: string;
  dataHubUrl?: string;
  storeConfig?: { storeId?: string; enablePersistence?: boolean };
  showGenomeNavigator?: boolean;
  showNavBar?: boolean;
  showToolBar?: boolean;
  showDisclosure?: boolean;
  width?: number;
  height?: number;
  darkMode?: boolean;
  onSessionUpdate?: (data: SessionData | null) => void;
}

export const GenomeHub: ComponentType<AppProps>;
export function useSessionData(): SessionData | null;
