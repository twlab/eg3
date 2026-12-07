import DisplayedRegionModel from "../DisplayedRegionModel";
import { ViewExpansion } from "../RegionExpander";

export interface TrackProps {
  id: string;
  trackIdx: number;
  viewWindowConfigData: any;
  bpRegionSize: number;
  basePerPixel: number;
  side: string;
  highlightElements: any;
  windowWidth: number;
  userViewRegion?: DisplayedRegionModel;
  handleDelete: (trackIndex: number) => void;
  globalTrackState: any;
  trackManagerState: any;
  dragX?: number;
  genomeConfig: any;
  genomeName?: string;
  visData?: ViewExpansion;
  trackManagerId: string;
  trackComponents: any;
  isScreenShotOpen: boolean;
  newDrawData: any;
  selfFetchTrigger?: any;
  selfFetchApi?: any;
  trackModel?: any;
  dataIdx: number;
  getConfigMenu: any;
  onCloseConfigMenu: () => void;
  useFineModeNav: boolean;
  trackManagerRef: any;
  setShow3dGene: any;
  isThereG3dTrack: boolean;
  signalTrackLoadComplete?: any;
  legendRef: any;
  staticRef: any;
  posRef: any;
  updateGlobalTrackConfig: any;
  sentScreenshotData: any;
  applyTrackConfigChange: any;
  containerRef: any;
  viewWindowConfigChange?: any;
  metaSets: any;
  onColorBoxClick: any;
  messageData: any;
  Toolbar: { [key: string]: any };
  handleRetryFetchTrack: (trackIdx: number) => void;
  /** Told when this track has committed its drawing of a band. */
  onBandDrawn?: (dataIdx: number) => void;
  initialLoad: any;
  selectedRegionSet: any;
  /** The user's legend width (Settings): what the column's text, a
      screenshot's legend and the menus are sized by. Never 0. */
  legendWidth: number;
  /** How wide the legend column is on screen: legendWidth, or 0 in the
      pangenome view with its legend inside the drawing. */
  columnWidth?: number;
  /** The pangenome view with its legend inside the drawing: no column, each
      track's name over its top-left, a haplotype's on its bars
      (PLAN-legend-inside.md). */
  legendInside?: boolean;
  /** True in the pangenome view: a haplotype's own tracks get that
      haplotype's colour in their legend (PLAN-tracks-gaps.md stage 2). */
  pangenomeView?: boolean;
  /** The pangenome's linear view with "Show gaps" on. */
  pangenomeGaps?: boolean;
  /** Changes one of this track's options, as the config menu does. */
  onConfigChange?: (
    key: string,
    value: string | number | boolean,
    trackId: string | null,
  ) => void;
}
