// Shared by the presenter's preview, the Lambda and the follower. Keep this
// module independent of AWS, Node and application state.
import { isBrowserView, isPrivateField } from "../view.mjs";

export const liveOptions = [
  "label", "color", "color2", "backgroundColor", "height", "displayMode",
  "yScale", "yMin", "yMax", "scoreMin", "scoreMax", "maxRows", "rowHeight",
  "alwaysDrawLabel", "primaryColor", "queryColor", "lineWidth", "logScale",
  "smooth", "aggregateMethod", "showLabels", "hiddenPixels", "opacity",
];

const trackFields = [
  "id", "name", "label", "type", "url", "indexUrl", "genome", "querygenome",
  "options", "flip", "isText",
];

function only(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => fields.includes(key) && !isPrivateField(key, value[key]));
}

// Built-in tracks can have no URL. Reject local names and IP literals, as
// well as credentials. Presenters must still check what each host serves.
export function isLiveUrl(value) {
  if (value == null || value === "") return true;
  if (typeof value !== "string" || !/^https?:\/\//i.test(value) || /[?#\\\s]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    if (url.username || url.password || !host.includes(".") ||
        /\.(?:localhost|local|internal)$/.test(host)) return false;
    // URL normalizes unusual IPv4 forms, including numeric loopback addresses.
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
    const [a, b] = host.split(".").map(Number);
    return a !== 0 && a !== 10 && a !== 127 && a < 224 &&
      !(a === 100 && b >= 64 && b < 128) && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b < 32) && !(a === 192 && b === 168);
  } catch {
    return false;
  }
}

function safeText(text) {
  return typeof text === "string" && !/url\s*\(|(?:blob|data|file):\/\//i.test(text) &&
    (!/https?:\/\//i.test(text) || isLiveUrl(text));
}

export function isLiveTrack(track) {
  if (!only(track, trackFields) || !safeText(track.type) || !track.type.trim() ||
      !isLiveUrl(track.url) || !isLiveUrl(track.indexUrl)) return false;
  if (track.id != null && (!Number.isSafeInteger(track.id) || track.id < 0)) return false;
  for (const key of ["name", "label", "genome", "querygenome"]) {
    if (track[key] != null && !safeText(track[key])) return false;
  }
  for (const key of ["flip", "isText"]) {
    if (track[key] != null && typeof track[key] !== "boolean") return false;
  }
  const options = track.options ?? {};
  return only(options, liveOptions) && Object.values(options).every(value =>
    typeof value === "boolean" || Number.isFinite(value) || safeText(value));
}

function isLiveHighlight(value) {
  return only(value, ["start", "end", "color", "display"]) &&
    Number.isFinite(value.start) && Number.isFinite(value.end) && value.end >= value.start &&
    (value.display == null || typeof value.display === "boolean") &&
    (value.color == null || safeText(value.color));
}

export function isLiveView(view) {
  return only(view, ["genomeId", "viewRegion", "tracks", "highlights"]) &&
    safeText(view.genomeId) && safeText(view.viewRegion) && !!view.viewRegion.trim() &&
    Array.isArray(view.tracks) && view.tracks.every(isLiveTrack) &&
    Array.isArray(view.highlights) && view.highlights.every(isLiveHighlight) &&
    isBrowserView(view);
}
