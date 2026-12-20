import React from "react";
import type OpenInterval from "../../../../models/OpenInterval";
import type TrackModel from "../../../../models/TrackModel";
import { ensureMaxListLength } from "../../../../models/util";
import { MicroscopyContext } from "./Microscopy";
import { MAX_NUMBER_THUMBNAILS } from "./OmeroSvgVisualizer";

const IDR = "https://idr.openmicroscopy.org/webclient";

function imageEndpoint(url: unknown, fallback: string): string {
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : fallback;
}

interface ImageRecord {
  imageId: string;
  details?: Record<string, unknown>;
}

interface OmeroHtmlVisualizerProps {
  data: { images: ImageRecord[] }[];
  viewWindow: OpenInterval;
  trackModel: TrackModel;
  imageAspectRatio: number;
  thumbnailHeight: number;
  height: number;
}

class OmeroHtmlVisualizer extends React.PureComponent<OmeroHtmlVisualizerProps> {
  static contextType = MicroscopyContext;
  declare context: React.ContextType<typeof MicroscopyContext>;

  render() {
    const { viewWindow, data, thumbnailHeight, height, imageAspectRatio, trackModel } = this.props;
    const openImage = this.context;
    // Preserve genomic order even when IDs are integer strings.
    const images = new Map<string, ImageRecord>();
    for (const row of data) {
      for (const image of row.images) images.set(String(image.imageId), image);
    }
    const imageIds = ensureMaxListLength([...images.keys()], MAX_NUMBER_THUMBNAILS);
    const imageWidth = thumbnailHeight * imageAspectRatio;
    const config = trackModel.apiConfig;
    const thumbnail = imageEndpoint(config?.thumbnailUrl, `${IDR}/render_thumbnail`);
    const full = imageEndpoint(config?.imageUrl, `${IDR}/render_image`);
    const detail = imageEndpoint(config?.detailUrl, `${IDR}/img_detail`);

    return (
      <div
        style={{
          // Include the offset in the plot's layout width. A relative left
          // shift places thumbnails outside the track's clipping wrapper.
          marginLeft: viewWindow.start,
          width: viewWindow.end - viewWindow.start,
          height,
          display: "grid",
          gap: "2px",
          gridTemplateColumns: `repeat(auto-fill, minmax(${imageWidth}px, 1fr))`,
          justifyItems: "center",
          alignItems: "start",
          marginBottom: "2px",
        }}
      >
        {imageIds.map((imageId) => {
          const id = encodeURIComponent(imageId);
          const thumbnailUrl = `${thumbnail}/${id}/${config?.thumbnailUrlSuffix ?? ""}`;
          const imageUrl = `${full}/${id}/${config?.imageUrlSuffix ?? ""}`;
          const details = images.get(imageId)?.details;
          const label = [
            details?.["Gene Symbol"] ?? details?.["Dataset Name"],
            details?.["Characteristics [Cell Line]"],
            `#${imageId}`,
          ].filter((value) => typeof value === "string" && value).join(" · ");

          return (
            <a
              key={imageId}
              href={imageUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View larger image ${imageId}`}
              title={label}
              style={{ width: imageWidth, height: thumbnailHeight, padding: 0 }}
              onClick={(event) => {
                // Standalone tracks and modified clicks retain native link behavior.
                if (!openImage || event.defaultPrevented || event.button !== 0 ||
                    event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                event.stopPropagation();
                openImage({
                  trackId: trackModel.id,
                  imageId,
                  imageUrl,
                  thumbnailUrl,
                  detailUrl: `${detail}/${id}/`,
                  label,
                });
              }}
            >
              <img style={{ width: "100%", height: "100%", objectFit: "contain" }}
                src={thumbnailUrl} alt={imageId} />
            </a>
          );
        })}
      </div>
    );
  }
}

export default OmeroHtmlVisualizer;
