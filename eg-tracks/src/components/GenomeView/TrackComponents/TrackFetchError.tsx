import { NETWORK_ERROR, ZOOM_REQUIRED } from "../../../getRemoteData/trackFetchError";

const corsGuide =
  "https://epgg.github.io/tracks/file-tracks#configure-your-web-server-to-enable-cors";

export function TrackFetchError({
  message,
  width,
  windowWidth,
  onRetry,
}: {
  message: string;
  width: number;
  windowWidth: number;
  onRetry: () => void;
}) {
  const compact = windowWidth < 460;
  // Retrying the same region cannot help. Leave the track available for drag zoom.
  if (typeof message === "string" && message.trim() === ZOOM_REQUIRED) {
    return (
      <div
        role="status"
        style={{
          width,
          height: 40,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#DFF1F1",
          borderRadius: 8,
          fontFamily: "Roboto, sans-serif",
          fontSize: compact ? 12 : 14,
          color: "#254c53",
          pointerEvents: "none",
        }}
      >
        {windowWidth < 300 ? "Zoom in to view" : "Region too large. Zoom in to view this track."}
      </div>
    );
  }
  return (
    <div
      onPointerDown={(event) => event.stopPropagation()}
      style={{
        width,
        height: 40,
        display: "flex",
        flexDirection: compact ? "column" : "row",
        alignItems: "center",
        justifyContent: "center",
        gap: compact ? 0 : 12,
        backgroundColor: "#fdf2f2",
        border: "1px solid #f5c6cb",
        borderRadius: 8,
        fontFamily: "Roboto, sans-serif",
        fontSize: compact ? 12 : 14,
        lineHeight: "17px",
        color: "#721c24",
      }}
    >
      <span role="status" style={{ fontSize: windowWidth < 185 ? 11 : undefined }}>
        {message}
      </span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
        <button
          type="button"
          style={{
            font: "inherit",
            color: "inherit",
            background: "transparent",
            border: 0,
            padding: 0,
            cursor: "pointer",
            textDecoration: "underline",
          }}
          onClick={onRetry}
        >
          Retry <span aria-hidden="true">↻</span>
        </button>
        {message === NETWORK_ERROR && (
          <a
            href={corsGuide}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#0756a3", textDecoration: "underline" }}
          >
            CORS setup
          </a>
        )}
      </span>
    </div>
  );
}
