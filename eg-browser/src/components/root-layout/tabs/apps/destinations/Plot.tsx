import Plotly from "plotly.js";
import createPlotlyComponent from "react-plotly.js/factory";

// The plotly.js package alias supplies the Cartesian bundle. The default
// React entry point would import the full distribution, including maps.
export default createPlotlyComponent(Plotly);
