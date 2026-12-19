/** Public options shared by the standalone module and the small React viewer. */
export interface Track {
  type: string;
  name?: string;
  label?: string;
  url?: string;
  indexUrl?: string;
  genome?: string;
  /** Assembly ID for the other side of a genome alignment. */
  querygenome?: string;
  flip?: boolean;
  showOnHubLoad?: boolean;
  options?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  tracks?: Track[];
}

export interface View {
  genomeName: string;
  /** Single chromosome, one-based, inclusive. */
  viewRegion: string;
}

export interface ViewerOptions {
  genomeName: string;
  viewRegion?: string;
  tracks?: Track[];
  dataHub?: string;
  catalogUrl?: string;
  customGenome?: {
    id: string;
    chromosomes: { name: string; length: number }[];
    defaultRegion: string;
    [key: string]: unknown;
  };
  showNavigation?: boolean;
  windowWidth?: number;
  onRegionChange?: (view: View) => void;
  onTrackError?: (error: { name: string; message: string }) => void;
}

export interface Browser {
  getView(): View;
  setRegion(region: string): void;
  setTracks(tracks: Track[]): void;
  loadHub(url: string): Promise<void>;
  on(event: "regionChange", listener: (view: View) => void): () => void;
  destroy(): void;
}
