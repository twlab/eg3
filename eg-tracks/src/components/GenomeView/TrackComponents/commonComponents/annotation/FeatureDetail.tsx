import PropTypes from "prop-types";
import React from "react";
import isEmpty from "lodash/isEmpty";
import Feature, {
  getFeatureHasStrand,
  getFeatureLength,
  getFeatureLocusString,
  getFeatureName,
  getFeatureStrand,
} from "../../../../../models/Feature";
import "../HoverToolTips/Tooltip.css";
import { CopyToClip } from "../CopyToClipboard";

/**
 * Box that contains feature details when an annotation is clicked.
 *
 * @author Silas Hsu
 */
interface FeatureDetailProps {
  feature: any;
  displayLocus?: string;
  category?: Record<string, { name?: string }>;
  queryEndpoint: any;
  type?: string;
}
class FeatureDetail extends React.PureComponent<FeatureDetailProps> {
  static propTypes = {
    feature: PropTypes.instanceOf(Feature).isRequired, // The Feature object for which to display info
    category: PropTypes.object,
    queryEndpoint: PropTypes.object,
  };

  render() {
    const { feature, category, queryEndpoint, type } = this.props;
    const name = getFeatureName(feature, type);

    const featureName =
      category && category[name] && category[name].name
        ? category[name].name
        : name;
    let linkOut;
    if (feature.id) {
      if (isEmpty(queryEndpoint)) {
        if (String(feature.id).startsWith("ENS")) {
          // given the ensembl naming pattern: https://uswest.ensembl.org/info/genome/stable_ids/index.html
          const ensemblURL = `http://www.ensembl.org/Multi/Search/Results?q=${feature.id}`;
          linkOut = (
            <a href={ensemblURL} target="_blank" rel="noopener noreferrer">
              Ensembl
              <span role="img" aria-label="Ensembl">
                🔗
              </span>
            </a>
          );
        } else {
          const ncbiURL = `https://www.ncbi.nlm.nih.gov/gene/?term=${
            String(feature.id).split(".")[0]
          }`;

          linkOut = (
            <a href={ncbiURL} target="_blank" rel="noopener noreferrer">
              NCBI
              <span role="img" aria-label="NCBI">
                🔗
              </span>
            </a>
          );
        }
      } else {
        const queryURL = `${queryEndpoint.endpoint}${String(feature.id)}`;
        linkOut = (
          <a href={queryURL} target="_blank" rel="noopener noreferrer">
            {queryEndpoint.name}
            <span role="img" aria-label={queryEndpoint.name}>
              🔗
            </span>
          </a>
        );
      }
    }

    return (
      <div>
        {featureName ? (
          <div className="Tooltip-major-text">
            {featureName} <CopyToClip value={featureName} />{" "}
          </div>
        ) : null}
        {feature.id ? (
          <div>
            {feature.id} {linkOut}
          </div>
        ) : null}
        <div>
          {this.props.displayLocus ?? getFeatureLocusString(feature)} ({getFeatureLength(feature)}bp)
        </div>
        {getFeatureHasStrand(feature, type) ? (
          <div>Strand: {getFeatureStrand(feature, type)}</div>
        ) : null}
      </div>
    );
  }
}

export default FeatureDetail;
