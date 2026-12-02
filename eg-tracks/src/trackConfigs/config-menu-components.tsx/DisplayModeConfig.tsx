
import SelectConfig from "./SelectConfig";
import {
  AnnotationDisplayModes,
  NumericalDisplayModes,
  InteractionDisplayMode,
  DynamicInteractionDisplayMode,
  BigWigZoomLevels,
  VcfColorScaleKeys,
  VcfDisplayModes,
  GraphDisplayModes,
  FiberDisplayModes,
  GenomeAlignDisplayModes,
} from "../config-menu-models.tsx/DisplayModes";

/**
 * A menu item for configuring display modes of annotation tracks.
 *
 * @param {Object} props - props as specified by React
 * @return {JSX.Element} element to render
 */
export function AnnotationDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      defaultValue={props.defaultValue}
      label="Display mode:"
      choices={AnnotationDisplayModes}
    />
  );
}

/**
 * A menu item for configuring display modes of numerical tracks.
 *
 * @param {Object} props - props as specified by React
 * @return {JSX.Element} element to render
 */
export function NumericalDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      defaultValue={props.defaultValue}
      label="Display mode:"
      choices={NumericalDisplayModes}
    />
  );
}

export function InteractionDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      label="Display mode:"
      defaultValue={InteractionDisplayMode.HEATMAP}
      choices={InteractionDisplayMode}
    />
  );
}

export function DynamicInteractionDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      label="Display mode:"
      defaultValue={DynamicInteractionDisplayMode.HEATMAP}
      choices={DynamicInteractionDisplayMode}
    />
  );
}

export function BigWigZoomLevelConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="zoomLevel"
      label="Zoom level:"
      defaultValue={BigWigZoomLevels.AUTO}
      choices={BigWigZoomLevels}
    />
  );
}

export function VcfColorScaleKeyConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="colorScaleKey"
      label="Color variant by:"
      defaultValue={VcfColorScaleKeys.AF}
      choices={VcfColorScaleKeys}
    />
  );
}

export function VcfDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      label="Display mode:"
      defaultValue={VcfDisplayModes.AUTO}
      choices={VcfDisplayModes}
    />
  );
}

export function GraphDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      label="Display mode:"
      defaultValue={GraphDisplayModes.FULL}
      choices={GraphDisplayModes}
    />
  );
}

export function FiberDisplayModeConfig(props) {
  return (
    <SelectConfig
      {...props}
      optionName="displayMode"
      label="Display mode:"
      defaultValue={FiberDisplayModes.AUTO}
      choices={FiberDisplayModes}
    />
  );
}

const MAX_FINE_BASES_PER_PIXEL = 100;

export function GenomeAlignDisplayModeConfig(props) {
  const disableFine =
    typeof props.basePerPixel === "number" &&
    props.basePerPixel > MAX_FINE_BASES_PER_PIXEL;
  const effectiveOptionsObjects = disableFine
    ? props.optionsObjects?.map((opts: any) =>
        opts?.displayMode === GenomeAlignDisplayModes.FINE
          ? { ...opts, displayMode: GenomeAlignDisplayModes.ROUGH }
          : opts,
      )
    : props.optionsObjects;

  return (
    <SelectConfig
      {...props}
      optionsObjects={effectiveOptionsObjects}
      disabledChoices={
        disableFine ? [GenomeAlignDisplayModes.FINE] : undefined
      }
      optionName="displayMode"
      label="Display mode:"
      defaultValue={GenomeAlignDisplayModes.AUTO}
      choices={GenomeAlignDisplayModes}
    />
  );
}
