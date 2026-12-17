import React from "react";
import PropTypes from "prop-types";
import ColorPicker from "./ColorPicker";

import "./CategoryColorConfig.css";

const OPTION_NAME = "category";
type CategoryColors = Record<string, { name?: string; color?: string }>;

interface CategoricalColorConfigProps {
  optionsObjects: { category?: CategoryColors }[];
  onOptionSet: (option: string, category: CategoryColors) => void;
  anchorPosition?: {
    left: number;
    top: number;
    pageX?: number;
    pageY?: number;
  };
}
export class CategoryColorConfig extends React.PureComponent<CategoricalColorConfigProps> {
  state = {
    categoryColors: this.getCategoryColors(),
  };

  static propTypes = {
    optionsObjects: PropTypes.arrayOf(PropTypes.object).isRequired,
    onOptionSet: PropTypes.func.isRequired,
  };

  componentDidUpdate(prevProps: CategoricalColorConfigProps) {
    // Update local state when props change
    if (prevProps.optionsObjects !== this.props.optionsObjects) {
      this.setState({ categoryColors: this.getCategoryColors() });
    }
  }

  getCategoryColors() {
    const { optionsObjects } = this.props;
    return optionsObjects.length === 1 ? optionsObjects[0]?.category : undefined;
  }

  handleColorChange = (categoryName: string, color: string) => {
    const { categoryColors } = this.state;
    if (!categoryColors) return;
    const newColors = {
      ...categoryColors,
      [categoryName]: { ...categoryColors[categoryName], color },
    };
    this.setState({ categoryColors: newColors });
    this.props.onOptionSet(OPTION_NAME, newColors);
  };

  render() {
    // Will only return something if there is one and only one track selected
    const categoryColors = this.state.categoryColors;
    if (!categoryColors) {
      return null;
    }

    const configs = Object.entries(categoryColors).map(([name, category]) => (
      <React.Fragment key={name}>
        {category.name || name}
        <div>
          <ColorPicker
            color={category.color}
            anchorPosition={this.props.anchorPosition}
            onChange={(color) => this.handleColorChange(name, color.hex)}
          />
        </div>
      </React.Fragment>
    ));
    return (
      <div className="TrackContextMenu-item">
        <div className="CategoryColorConfig-table">
          <span className="MethylColorConfig-header">Category</span>
          <span className="MethylColorConfig-header">Color</span>
          {configs}
        </div>
        <i>Specify default color for each category in a data hub.</i>
      </div>
    );
  }
}

export default CategoryColorConfig;
