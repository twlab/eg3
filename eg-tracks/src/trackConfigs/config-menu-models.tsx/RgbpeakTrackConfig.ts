import { TrackConfig } from "./TrackConfig";
import { AnnotationDisplayModes } from "./DisplayModes";
import { AnnotationDisplayModeConfig } from "../config-menu-components.tsx/DisplayModeConfig";
import { BackgroundColorConfig, PrimaryColorConfig } from "../config-menu-components.tsx/ColorConfig";
import HeightConfig from "../config-menu-components.tsx/HeightConfig";
import HiddenPixelsConfig from "../config-menu-components.tsx/HiddenPixelsConfig";
import YscaleConfig from "../config-menu-components.tsx/YscaleConfig";

export class RgbpeakTrackConfig extends TrackConfig {
  getMenuComponents() {
    const density = this.getOptions().displayMode === AnnotationDisplayModes.DENSITY;
    return [
      ...super.getMenuComponents(),
      AnnotationDisplayModeConfig,
      HeightConfig,
      ...(density ? [PrimaryColorConfig] : [HiddenPixelsConfig]),
      YscaleConfig,
      BackgroundColorConfig,
    ];
  }
}
