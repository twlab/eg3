export const CORS_GUIDE =
  "https://epgg.github.io/tracks/file-tracks#configure-your-web-server-to-enable-cors";

// A failed cross-origin fetch can look identical to DNS, TLS or connectivity
// failures. Do not diagnose CORS from a generic fetch rejection alone.
export const NETWORK_ERROR = "Possible CORS or network error";
// Workers pass plain messages to the track cache, including local file reads.
export const ZOOM_REQUIRED = "Please zoom in to see content.";

export const LOCAL_FILE_REQUIRED = "Re-add your file in Tracks → Local Tracks.";
export const LOCAL_TEXT_FILE_REQUIRED = "Re-add your file in Tracks → Local Text Tracks.";

export function trackFetchMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message :
    typeof error === "string" ? error : "";

  // Some file readers append the complete URL, including signed query
  // parameters. Only send a short diagnostic to the track and screenshots.
  const status = message.match(/^HTTP(?: error! status:)?\s+([45]\d\d)\b/i)?.[1];
  if (status === "404") return "File not found (HTTP 404)";
  if (status === "401" || status === "403") return `Access denied (HTTP ${status})`;
  if (status) return `Request failed (HTTP ${status})`;
  if (/fetch returned status 200, expected 206/i.test(message)) {
    return "Server does not support byte-range requests";
  }
  if (/^(?:TypeError: )?(?:Failed to fetch|NetworkError when attempting to fetch resource|Network request failed|Load failed|Blocked by CORS|CORS error|Cross-Origin Request Blocked)\b/i.test(message)) {
    return NETWORK_ERROR;
  }
  if (!message || /https?:\/\//i.test(message)) return fallback;
  return message;
}
