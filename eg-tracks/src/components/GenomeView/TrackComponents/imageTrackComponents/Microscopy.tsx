import { createContext, useLayoutEffect, useRef, useState } from "react";
import "./Microscopy.css";

export interface MicroscopyImage {
  trackId: string | number;
  imageId: string;
  imageUrl: string;
  thumbnailUrl: string;
  detailUrl: string;
  label: string;
}

export const MicroscopyContext = createContext<((image: MicroscopyImage) => void) | null>(null);

export function MicroscopyPane({ image }: { image: MicroscopyImage }) {
  // Keep zoom when the pane moves. A different image starts fitted to the pane.
  return <ImageViewer key={image.imageUrl} image={image} />;
}

function ImageViewer({ image }: { image: MicroscopyImage }) {
  const [source, setSource] = useState<"full" | "thumbnail" | "failed">("full");
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const lastZoom = useRef(1);

  // Zoom around the center, including after scrolling to inspect a detail.
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box) return;
    const ratio = zoom / lastZoom.current;
    box.scrollLeft = (box.scrollLeft + box.clientWidth / 2) * ratio - box.clientWidth / 2;
    box.scrollTop = (box.scrollTop + box.clientHeight / 2) * ratio - box.clientHeight / 2;
    lastZoom.current = zoom;
  }, [zoom]);

  return (
    <section className="eg-microscopy" aria-label={image.label}>
      <div className="eg-microscopy-controls">
        <strong title={image.label}>{image.label}</strong>
        {source !== "failed" && (
          <>
            <button type="button" disabled={zoom === 1} aria-label="Zoom out of image"
              onClick={() => setZoom(zoom / 2)}>−</button>
            <button type="button" aria-label="Fit image to pane" title="Fit image to pane"
              onClick={() => setZoom(1)}>Fit</button>
            <button type="button" disabled={zoom === 8} aria-label="Zoom in on image"
              onClick={() => setZoom(zoom * 2)}>+</button>
          </>
        )}
        <a href={image.detailUrl} target="_blank" rel="noopener noreferrer">
          OMERO <span aria-hidden="true">↗</span>
        </a>
      </div>
      <div className="eg-microscopy-viewport" ref={viewport}>
        {source !== "failed" && (
          <img
            alt={image.label}
            src={source === "full" ? image.imageUrl : image.thumbnailUrl}
            style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
            onError={() => setSource(source === "full" ? "thumbnail" : "failed")}
          />
        )}
      </div>
      {source !== "full" && (
        <div className="eg-microscopy-status" role="status">
          {source === "thumbnail" ? "Thumbnail preview" : "Image unavailable"} · Open OMERO for details.
        </div>
      )}
    </section>
  );
}
