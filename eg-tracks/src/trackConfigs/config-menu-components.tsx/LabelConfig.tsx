import SingleInputConfig from "./SingleInputConfig";

/**
 * Context menu item for setting track labels.
 *
 * @param {Object} props - props as specified by React
 * @return {JSX.Element} element to render
 */
export default function LabelConfig(props) {
  // Renaming only affects the row that opened a multi-track menu.
  const target = props.optionsObjects.find(
    (options: { trackId: string }) => String(options.trackId) === String(props.trackId),
  );
  return (
    <SingleInputConfig
      {...props}
      optionsObjects={target ? [target] : props.optionsObjects}
      optionName="label"
      label="Track label:"
      hasSetButton={true}
    />
  );
}
