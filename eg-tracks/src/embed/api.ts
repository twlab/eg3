/** Public options shared by the standalone module and the small React viewer. */
export interface Track {
  type: string;
  name?: string;
  label?: string;
  url?: string;
  indexUrl?: string;
  /** Local refBed and its two indexes when opening a genome project. */
  fileObj?: File;
  files?: File[];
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

interface ViewerSettings {
  /** Local indexed DNA, read on demand. Takes precedence over publicFasta. */
  reference?: { fasta: File; index: File; gzi?: File };
  viewRegion?: string;
  tracks?: Track[];
  dataHub?: string;
  showNavigation?: boolean;
  windowWidth?: number;
  onRegionChange?: (view: View) => void;
  onTrackError?: (error: { name: string; message: string }) => void;
}

/** Options for a named catalog or inline assembly. Kept extensible for existing hosts. */
export interface ViewerOptions extends ViewerSettings {
  genomeName: string;
  genomeUrl?: never;
  catalogUrl?: string;
  customGenome?: {
    id: string;
    chromosomes: { name: string; length: number }[];
    defaultRegion: string;
    [key: string]: unknown;
  };
}

/** Both lightweight viewers also accept a direct assembly URL. */
export type ViewerInput = ViewerOptions | (ViewerSettings & {
  /** A single GenomeHub assembly JSON. Its id supplies the genome name. */
  genomeUrl: string;
  /** If specified, require this exact assembly id. */
  genomeName?: string;
  catalogUrl?: never;
  customGenome?: never;
});

export interface Browser {
  getView(): View;
  /** Read up to 1 Mb of indexed FASTA, one-based inclusive. Defaults to the current view. */
  getSequence(region?: string): Promise<string>;
  setRegion(region: string): void;
  setTracks(tracks: Track[]): void;
  loadHub(url: string): Promise<void>;
  on(event: "regionChange", listener: (view: View) => void): () => void;
  destroy(): void;
}
