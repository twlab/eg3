import React from "react";
import PropTypes from "prop-types";
import flatten from "lodash/flatten";
import OpenInterval from "../../../../models/OpenInterval";

import { ensureMaxListLength } from "../../../../models/util";
import TrackModel from "../../../../models/TrackModel";
export const MAX_NUMBER_THUMBNAILS = 384; // image number of 1 run in idr web UI

export const THUMBNAIL_PADDING = 2;
interface ImageProperties {
  viewWindow: any;
  width: number;
  height: number;
  thumbnailHeight: number;
  imageAspectRatio: number;

  data: any; // You can replace 'any' with a more specific type if you know the structure of 'data'
  trackModel: any; // Similarly, replace 'any' with a more specific type if you know the structure of 'trackmodel'
}
interface ComponentState {
  imageData: any[]; // Assuming imageData is an array, you can replace 'any' with a more specific type if needed
  isLoading: boolean;
}

export class OmeroSvgVisualizer extends React.PureComponent<
  ImageProperties,
  ComponentState
> {
  static propTypes = {
    options: PropTypes.object,
    data: PropTypes.array.isRequired,
    viewWindow: PropTypes.instanceOf(OpenInterval),
    width: PropTypes.number,
    trackModel: PropTypes.instanceOf(TrackModel),
    imageAspectRatio: PropTypes.number,
  };

  constructor(props) {
    super(props);
    this.state = {
      imageData: [],
      isLoading: false,
    };
  }

  async componentDidMount() {
    await this.fetchAllImage();
  }

  async componentDidUpdate(prevProps, prevState, snapshot) {
    if (prevProps.data !== this.props.data) {
      await this.fetchAllImage();
    }
  }

  fetchAllImage = async () => {
    const { data } = this.props;
    const imageAllIds = flatten(
      data.map((d) => d.images.map((img) => img.imageId))
    );
    const imageIds = ensureMaxListLength(imageAllIds, MAX_NUMBER_THUMBNAILS);
    this.setState({ isLoading: true });
    const imageData = await Promise.all(imageIds.map((id) => this.fetchImageData(id)));
    this.setState({ imageData, isLoading: false });
  };

  fetchImageData = async (imgId) => {
    try {
      const { thumbnailData, thumbnailUrl, thumbnailUrlSuffix } =
        this.props.trackModel.apiConfig;
      if (thumbnailData) {
        const url = `${thumbnailData}/?id=${encodeURIComponent(imgId)}`;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`OMERO thumbnail request failed (${response.status})`);
        }
        const thumbnails: Record<string, string> = await response.json();
        return thumbnails[imgId];
      }
      if (!thumbnailUrl) return;
      const url = `${thumbnailUrl}/${encodeURIComponent(imgId)}/${thumbnailUrlSuffix ?? ""}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`OMERO thumbnail request failed (${response.status})`);
      }
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    } catch (error) {
      console.error("Unable to load OMERO thumbnail.", error);
    }
  };

  render() {
    const { viewWindow, width, height, thumbnailHeight, imageAspectRatio } =
      this.props;
    const { imageData, isLoading } = this.state;
    const imageWidth = thumbnailHeight * imageAspectRatio;
    let x = 0,
      y = THUMBNAIL_PADDING,
      rowImgCount = 0;
    const imgs = imageData.map((img, idx) => {
      x =
        viewWindow.start +
        (idx - rowImgCount) * (THUMBNAIL_PADDING + imageWidth);
      if (x + imageWidth > viewWindow.end) {
        x = viewWindow.start;
        y += THUMBNAIL_PADDING + thumbnailHeight;
        rowImgCount = idx;
      }
      return (
        <image
          key={idx}
          xlinkHref={img}
          x={x}
          y={y}
          height={thumbnailHeight}
          width={imageWidth}
        />
      );
    });
    if (isLoading) {
      return <p>Loading...</p>;
    } else {
      return (
        <svg
          width={width}
          height={height}
          version="1.1"
          xmlns="http://www.w3.org/2000/svg"
          xmlnsXlink="http://www.w3.org/1999/xlink"
        >
          {imgs}
        </svg>
      );
    }
  }
}
