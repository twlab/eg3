import React, { useId, useState } from "react";

import aggregateOptions from "../config-menu-models.tsx/aggregateOptions";

import "./TrackContextMenu.css";
interface SingleInputConfigProps {
  // Extend with ItemProps
  optionName: string;
  label: string;
  defaultValue?: any;
  multiValue?: any;
  hasSetButton?: boolean;
  getInputElement?: any;
  optionsObjects?: any;
  onOptionSet?: any;
  trackId?: any;
}

const SingleInputConfig: React.FC<SingleInputConfigProps> = ({
  optionsObjects,
  optionName,
  label,
  defaultValue = "",
  multiValue = "[multiple values]",
  hasSetButton,
  getInputElement,
  onOptionSet,
  trackId,
}) => {
  const inputId = useId();
  const [inputValue, setInputValue] = useState(() =>
    aggregateOptions(optionsObjects, optionName, defaultValue, multiValue)
  );

  // Apply explicit changes to the current selection before a new menu can open.
  const apply = (value: any) => onOptionSet?.(optionName, value, trackId);
  const handleInputChange = (value: any) => {
    setInputValue(value);
    if (!hasSetButton) apply(value);
  };

  const inputElement = getInputElement ? (
    getInputElement(inputValue, handleInputChange)
  ) : (
    <input
      type="text"
      value={inputValue}
      onChange={(event) => handleInputChange(event.target.value)}
    />
  );

  // A mixed selection should show a dash, never a checked box.
  const isCheckbox = inputElement.type === "input" && inputElement.props.type === "checkbox";
  const inputProps = isCheckbox
    ? {
        id: inputId,
        checked: inputValue === multiValue ? false : Boolean(inputValue),
        ref: (node: HTMLInputElement | null) => {
          if (node) node.indeterminate = inputValue === multiValue;
        },
      }
    : { id: inputId };
  const caption = typeof label === "string" ? label.replace(/:$/, "") : label;
  return (
    <div className="TrackContextMenu-item TrackContextMenu-field">
      <label htmlFor={inputId}>{caption}</label>
      <div
        className="TrackContextMenu-control"
        onKeyDown={(event) => {
          if (hasSetButton && event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            apply(inputValue);
          }
        }}
      >
        {React.cloneElement(inputElement, inputProps)}
        {hasSetButton && (
          <button type="button" className="TrackContextMenu-set" onClick={() => apply(inputValue)}>
            Set
          </button>
        )}
      </div>
    </div>
  );
};

export default SingleInputConfig;
