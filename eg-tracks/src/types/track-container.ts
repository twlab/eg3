import DisplayedRegionModel from "../models/DisplayedRegionModel";
import type { SequenceData } from "../models/SequenceData";
import TrackModel from "../models/TrackModel";
import { IGenome } from "./genome-hub";
import type { SearchTab } from "../geneSearch/sources";

// add the same props that were being passed into TrackContainer.tsx
export interface ITrackContainerState {
  tracks: TrackModel[];
  getGeneTabs?: () => SearchTab[];
  highlights: Array<any>;
  genomeConfig?: any;
  legendWidth: number;
  showGenomeNav?: boolean;
  showToolBar?: boolean;
  onNewRegion: (startbase: number, endbase: number) => void;
  onNewHighlight: (highlightState: Array<any>) => void;
  onTracksChange: (trackSelected: TrackModel[]) => void;
  onSetSelected: (set: any, genomeCoordinate: GenomeCoordinate | null) => void;
  onNewRegionSelect: (
    startbase: number,
    endbase: number,
    highlightSearch?: boolean,
  ) => void;
  viewRegion: DisplayedRegionModel | undefined | null;
  userViewRegion: DisplayedRegionModel | undefined | null;
  tool: ToolState;
  Toolbar: { [key: string]: any };
  selectedRegionSet: any;
  setScreenshotData: any;
  isScreenShotOpen: boolean;
  currentState: any;
  darkTheme: boolean;
  width?: number | null;
  height?: number | null;
}

export interface SequenceSource {
  getData(region: DisplayedRegionModel): Promise<SequenceData[]>;
}

export interface ITrackContainerRepresentableProps {
  sequenceSource?: SequenceSource;
  tracks: ITrackModel[];
  genomeName: string;
  customGenome?: boolean;
  highlights: IHighlightInterval[];
  genomeConfig: IGenome;
  legendWidth: number;
  showGenomeNav: boolean;
  showToolBar: boolean;
  onNewRegion: (genomeCoordinate: GenomeCoordinate) => void | null | undefined;
  onNewHighlight: (highlightState: Array<any>) => void | null | undefined;
  onTracksChange: (trackSelected: ITrackModel[]) => void | null | undefined;
  onSetSelected: (
    set: any,
    genomeCoordinate: GenomeCoordinate | null,
  ) => void | null | undefined;
  onNewRegionSelect: (
    genomeCoordinate: GenomeCoordinate,
  ) => void | null | undefined;
  viewRegion: GenomeCoordinate | null;
  userViewRegion: GenomeCoordinate | null;
  tool: ToolState;
  Toolbar?: any;
  selectedRegionSet: any;
  setScreenshotData: any;
  isScreenShotOpen: boolean;
  overrideViewRegion: GenomeCoordinate | null;
  currentState: any;
  darkTheme: boolean;
  height?: number | null;
  width?: number | null;
}

// MARK: Track Model

export type GenomeCoordinate =
  | `chr${number | string}:${number}-${number}`
  | `chr${number | string}:${number}-chr${number | string}-${number}`;

export interface TrackOptions {
  label?: string;
  [k: string]: any;
}

export interface ITrackModelMetadata {
  "Track Type"?: string;
  genome?: string;
  [k: string]: any;
}

export interface QueryEndpoint {
  name?: string;
  endpoint?: string;
}

export interface ITrackModel {
  name: string;
  genome?: string;
  isText?: boolean;
  textConfig?: { subType?: string; isFileHuge?: boolean };
  label?: string;
  type?: string;
  filetype?: string;
  options?: TrackOptions;
  url: string;
  indexUrl?: string;
  metadata: ITrackModelMetadata;
  datahub?: string;
  fileObj?: Blob;
  files?: Blob | File[];
  apiConfig?: Record<string, string>;
  queryEndpoint?: QueryEndpoint;
  querygenome?: string;
  id: number | string;
  isSelected: boolean;
  flip?: boolean;
  details?: unknown;
  tracks?: ITrackModel[];
  changeConfigInitial?: boolean;
}

export interface IHighlightInterval {
  start: number;
  end: number;
  display: boolean;
  color: string;
  tag: string;
}

// MARK: Utility

export const Tool = {
  Drag: "Drag",
  Reorder: "Reorder",
  Highlight: "Highlight",
  Zoom: "Zoom",
  PanLeft: "PanLeft",
  PanRight: "PanRight",
  ZoomOutOneThirdFold: "ZoomOutOneThirdFold",
  ZoomOutOneFold: "ZoomOutOneFold",
  ZoomOutFiveFold: "ZoomOutFiveFold",
  ZoomInOneThirdFold: "ZoomInOneThirdFold",
  ZoomInOneFold: "ZoomInOneFold",
  ZoomInFiveFold: "ZoomInFiveFold",
  highlightMenu: "highlightMenu",
  ReorderMany: "ReorderMany",
  History: "History",
  SelectAll: "SelectAll",
} as const;

export type Tool = (typeof Tool)[keyof typeof Tool];

export const TOGGLE_TOOLS: ReadonlySet<string> = new Set([
  Tool.Drag,
  Tool.Reorder,
  Tool.Highlight,
  Tool.Zoom,
  Tool.highlightMenu,
  Tool.ReorderMany,
  Tool.History,
]);

export const ACTION_TOOLS: ReadonlySet<string> = new Set([
  Tool.PanLeft,
  Tool.PanRight,
  Tool.ZoomOutOneThirdFold,
  Tool.ZoomOutOneFold,
  Tool.ZoomOutFiveFold,
  Tool.ZoomInOneThirdFold,
  Tool.ZoomInOneFold,
  Tool.ZoomInFiveFold,
  Tool.SelectAll
]);

export interface ToolState {
  /** Currently selected toggle tool, or null if none */
  tool: string | null;

  /** The most recently dispatched action tool, or null */
  actionTool: string | null;
  /** Increments each time an action tool is dispatched, for force-triggering */
  actionCount: number;
}
