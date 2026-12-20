import { AnnotationTrackConfig, DEFAULT_OPTIONS } from "./AnnotationTrackConfig";
import { AnnotationDisplayModes } from "./DisplayModes";
import { AnnotationDisplayModeConfig } from "../config-menu-components.tsx/DisplayModeConfig";
import { BackgroundColorConfig, PrimaryColorConfig } from "../config-menu-components.tsx/ColorConfig";
import HiddenPixelsConfig from "../config-menu-components.tsx/HiddenPixelsConfig";
import HeightConfig from "../config-menu-components.tsx/HeightConfig";
import LabelConfig from "../config-menu-components.tsx/LabelConfig";
import MaxRowsConfig from "../config-menu-components.tsx/MaxRowsConfig";
import RowHeightConfig from "../config-menu-components.tsx/RowHeightConfig";
import type TrackModel from "../../models/TrackModel";
import { PAIRWISE_COLORS, SNV2_COLORS } from "../../models/SegmentFeature";

export function indexedOptions(type: string) {
  const images = type === "omero4dn";
  return {
    defaultOptions: {
      ...DEFAULT_OPTIONS,
      hiddenPixels: 0,
      maxRows: images ? 20 : 1,
      rowHeight: images ? 22 : type === "snv2" ? 25 : 19,
      backgroundColor: "var(--bg-color)",
      ...(images ? { color: "#175e88", aggregateMethod: "SUM" } : {
        segmentColors: type === "snv2" ? SNV2_COLORS : PAIRWISE_COLORS,
      }),
    },
    labelInViewWindow: true,
    rowPadding: 2,
    getGenePadding: images ? 2 : -1,
  };
}

/** The legacy segment and 4DN files share the same full / count-density views. */
export class IndexedAnnotationTrackConfig extends AnnotationTrackConfig {
  constructor(track: TrackModel) {
    super(track);
    this.setDefaultOptions(indexedOptions(track.type).defaultOptions);
  }

  getMenuComponents() {
    const items = [LabelConfig, AnnotationDisplayModeConfig];
    if (this.getOptions().displayMode === AnnotationDisplayModes.DENSITY) {
      items.push(HeightConfig, PrimaryColorConfig);
    } else {
      if (this.trackModel.type === "omero4dn") items.push(PrimaryColorConfig);
      items.push(RowHeightConfig, MaxRowsConfig, HiddenPixelsConfig);
    }
    return [...items, BackgroundColorConfig];
  }
}
