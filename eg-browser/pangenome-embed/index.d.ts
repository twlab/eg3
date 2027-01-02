export type Assembly = "hg38" | "t2t-chm13-v2.0";
export type Graph = "example-1" | "hprc-2.1";
export type Mode = "linear" | "tube" | "variants" | "sequence" | "walks" | "epigenome";
export type SignalLayer = "ont" | "pacbio" | "rna";

/** Portable built-in comparison from a Full browser session. */
export interface ComparisonView {
  graph: Graph;
  assembly: Assembly;
  /** One-based inclusive reference interval. */
  position: string;
  lanes: string[];
  mode: Mode;
  layers: SignalLayer[];
  overlay?: boolean;
  site?: number;
  cpg?: { row: number; key: number | string };
  walk?: { start: number; end: number };
  density?: { metric: "nodes" | "branches"; pin?: { contig: string; bin: number } | null };
}
export interface ViewerOptions extends Partial<ComparisonView> {
  theme?: "light" | "dark";
  onChange?: (view: ComparisonView) => void;
  onError?: (error: Error) => void;
}
export interface PangenomeHandle {
  /** Resolves when the graph and path list are available. Interval reads are asynchronous. */
  readonly ready: Promise<void>;
  getView(): ComparisonView;
  getLink(): string;
  setView(view: ComparisonView): void;
  setRegion(position: string): void;
  destroy(): void;
}
export function createPangenome(element: HTMLElement, options?: ViewerOptions): PangenomeHandle;
