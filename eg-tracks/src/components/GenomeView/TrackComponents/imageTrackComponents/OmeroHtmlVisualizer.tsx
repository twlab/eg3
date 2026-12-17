import React from "react";
import PropTypes from "prop-types";
import { Actions } from "flexlayout-react";
import OpenInterval from "../../../../models/OpenInterval";
import { MAX_NUMBER_THUMBNAILS } from "./OmeroSvgVisualizer";
import {
  ensureMaxListLength,
  variableIsObject,
} from "../../../../models/util";
import {
  addTabSetToLayout,
  initialLayout,
  tabIdExistInLayout,
} from "../../../../models/layoutUtils";
import TrackModel from "../../../../models/TrackModel";

const apiConfig = {
  detailUrl: "https://idr.openmicroscopy.org/webclient/img_detail",
  imageUrl: "https://idr.openmicroscopy.org/webclient/render_image",
  imageUrlSuffix: "",
  thumbnailUrl: "https://idr.openmicroscopy.org/webclient/render_thumbnail",
  thumbnailUrlSuffix: "",
};

function imageEndpoint(url: unknown, fallback: string): string {
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : fallback;
}

interface ObjectAsTableProps {
  title?: string;
  content: any;
}

interface OmeroHtmlVisualizerProps {
  options?: any;
  data: { images: { imageId: string }[] }[];
  viewWindow: OpenInterval;
  trackModel: TrackModel;
  imageAspectRatio: number;
  layout?: any;
  layoutModel: any;
  thumbnailHeight: any;
  height: any;
  onSetImageInfo: any;
  onSetLayout?: (layout: any) => void;
  onShowTooltip?: (tooltip: React.ReactNode) => void;
  onHideTooltip?: () => void;
  isThereG3dTrack: boolean;
}

export function ObjectAsTable(props: ObjectAsTableProps) {
  const { title, content } = props;

  if (typeof content === "string") {
    return <div>{content}</div>;
  }

  const rows = Object.entries(content).map((values, idx) => {
    let tdContent;
    if (React.isValidElement(values[1])) {
      tdContent = values[1];
    } else if (variableIsObject(values[1])) {
      tdContent = <ObjectAsTable content={values[1]} />;
    } else {
      tdContent = Array.isArray(values[1]) ? values[1].join(" > ") : values[1];
    }
    return (
      <tr key={idx}>
        <td>{values[0]}</td>
        <td>{tdContent}</td>
      </tr>
    );
  });

  const tableTitle = title ? <h6>{title}</h6> : "";

  return (
    <React.Fragment>
      {tableTitle}
      <table className="table table-sm table-striped">
        <tbody>{rows}</tbody>
      </table>
    </React.Fragment>
  );
}

class OmeroHtmlVisualizer extends React.PureComponent<OmeroHtmlVisualizerProps> {
  static propTypes = {
    options: PropTypes.object,
    data: PropTypes.array.isRequired,
    viewWindow: PropTypes.instanceOf(OpenInterval),
    trackModel: PropTypes.instanceOf(TrackModel),
    imageAspectRatio: PropTypes.number,
  };

  newPanelWithImage = (
    imageId: string,
    imageUrl: string,
    imageUrlSuffix: string,
    detailUrl: string
  ) => {
    const { onSetLayout, layout = initialLayout } = this.props;
    if (!onSetLayout) return;
    const tabsetId = "tabset" + imageId;
    if (tabIdExistInLayout(layout, imageId)) {
      // Image already rendered, highlight it by making the tabset active
      this.props.layoutModel.doAction(Actions.setActiveTabset(tabsetId));
      return;
    }

    const addLayout = {
      type: "tabset",
      id: tabsetId,
      children: [
        {
          type: "tab",
          name: "Image",
          component: "omero",
          id: imageId,
          config: {
            imageId,
            tabId: imageId,
            imageUrl,
            imageUrlSuffix,
            detailUrl,
          },
        },
      ],
    };

    onSetLayout(addTabSetToLayout(addLayout, layout));
  };

  renderTooltip = (
    imgHash: Record<string, any>,
    imgId: string,
    imageUrl: string,
    imageUrlSuffix: string,
    detailUrl: string
  ) => {
    const details = imgHash[imgId].details;
    const detailButton = imageEndpoint(details?.id, "") ? (
      <a
        href={details.id}
        role="button"
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-success btn-sm"
      >
        See details in 4DN data portal
      </a>
    ) : null;

    this.props.onShowTooltip?.(
      <>
        <div>
          {this.props.onSetLayout ? (
            <button
              type="button"
              className="btn btn-info btn-sm"
              onClick={() =>
                this.newPanelWithImage(imgId, imageUrl, imageUrlSuffix, detailUrl)
              }
            >
              View larger image
            </button>
          ) : (
            <a
              href={`${imageUrl}/${encodeURIComponent(imgId)}/${imageUrlSuffix}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              View larger image
            </a>
          )}{" "}
          {detailButton}
        </div>
        {details && <ObjectAsTable content={details} />}
      </>
    );
  };

  render() {
    const {
      viewWindow,
      data,
      thumbnailHeight,
      height,
      imageAspectRatio,
    } = this.props;

    const imageHash: Record<string, any> = Object.create(null);
    data.forEach((d) => {
      d.images.forEach((img) => {
        imageHash[img.imageId] = img;
      });
    });

    const imageAllIds = Object.keys(imageHash);
    const imageIds = ensureMaxListLength(imageAllIds, MAX_NUMBER_THUMBNAILS);
    const imageHeight = `${thumbnailHeight}px`;
    const imageWidth = `${thumbnailHeight * imageAspectRatio}px`;
    const containerWidth = `${viewWindow.end - viewWindow.start}px`;
    const leftPadding = `${viewWindow.start}px`;
    const gtc = `repeat(auto-fill, minmax(${imageWidth}, 1fr))`;

    const config = this.props.trackModel.apiConfig;
    const thumbnailUrl = imageEndpoint(config?.thumbnailUrl, apiConfig.thumbnailUrl);
    const imageUrl = imageEndpoint(config?.imageUrl, apiConfig.imageUrl);
    const detailUrl = imageEndpoint(config?.detailUrl, apiConfig.detailUrl);
    const thumbnailUrlSuffix = config?.thumbnailUrlSuffix ?? apiConfig.thumbnailUrlSuffix;
    const imageUrlSuffix = config?.imageUrlSuffix ?? apiConfig.imageUrlSuffix;

    const imgs = imageIds.map((imageId) => {
      const id = encodeURIComponent(imageId);
      const url = `${thumbnailUrl}/${id}/${thumbnailUrlSuffix}`;
      // The standalone browser has no FlexLayout or tooltip host. A direct
      // link also supports keyboard activation and opening in another tab.
      return (
        <a
          key={imageId}
          href={`${imageUrl}/${id}/${imageUrlSuffix}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`View larger image ${imageId}`}
          style={{ width: imageWidth, height: imageHeight, padding: 0 }}
          onClick={(event) => {
            if (!this.props.onShowTooltip) return;
            event.preventDefault();
            this.renderTooltip(
              imageHash,
              imageId,
              imageUrl,
              imageUrlSuffix,
              detailUrl
            );
          }}
        >
          <img
            style={{ width: "100%", height: "auto" }}
            src={url}
            alt={imageId}
          />
        </a>
      );
    });

    return (
      <div
        style={{
          position: "relative",
          left: leftPadding,
          width: containerWidth,
          height,
          display: "grid",
          gap: "2px",
          gridTemplateColumns: gtc,
          justifyItems: "center",
          alignItems: "start",
          marginBottom: "2px",
        }}
      >
        {imgs}
      </div>
    );
  }
}

export default OmeroHtmlVisualizer;
