import { DefaultAggregators } from "../../../models/FeatureAggregator";
import { ScaleChoices } from "../../../models/ScaleChoices";
import { DynamicInteractionDisplayMode } from "../../../trackConfigs/config-menu-models.tsx/DisplayModes";

// Options are needed for saved tracks before the animation renderer loads.
export const defaultDynamic = {
  aggregateMethod: DefaultAggregators.types.MEAN,
  height: 80,
  yScale: ScaleChoices.AUTO,
  yMax: 10,
  yMin: 0,
  smooth: 0,
  color: "blue",
  backgroundColor: "white",
  playing: true,
  speed: [10],
  dynamicColors: [],
  useDynamicColors: false,
  dynamicLabels: [],
};

export const defaultDynamicInteraction = {
  color: "#B8008A",
  color2: "#006385",
  backgroundColor: "white",
  scoreScale: ScaleChoices.AUTO,
  scoreMax: 10,
  scoreMin: 0,
  height: 500,
  playing: true,
  speed: [5],
  lineWidth: 1,
  useDynamicColors: false,
  dynamicColors: [] as any[],
  displayMode: DynamicInteractionDisplayMode.HEATMAP,
};
