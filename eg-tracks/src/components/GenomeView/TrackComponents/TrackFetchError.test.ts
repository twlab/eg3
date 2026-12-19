import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LOCAL_FILE_REQUIRED, LOCAL_TEXT_FILE_REQUIRED, trackFetchMessage } from "../../../getRemoteData/trackFetchError";
import { TrackFetchError } from "./TrackFetchError";

const url = "https://data.example.org/sample.gz.tbi?sig=private";
function placeholder(error: Error, windowWidth = 240) {
  return renderToStaticMarkup(
    createElement(TrackFetchError, {
      message: trackFetchMessage(error, "Could not load track data"),
      width: 720,
      windowWidth,
      onRetry: () => {},
    }),
  );
}

it.each([
  "Failed to fetch",
  "NetworkError when attempting to fetch resource.",
  "Load failed",
  "Blocked by CORS",
])("links to CORS setup for opaque fetch failures (%s)", (message) => {
  const html = placeholder(new TypeError(message + " fetching " + url));
  expect(html).toContain("Possible CORS or network error");
  expect(html).not.toContain("private");
  expect(html).toContain("Retry");
  expect(html).toContain("</button><a");
  expect(html).toContain('href="https://epgg.github.io/tracks/file-tracks#configure-your-web-server-to-enable-cors"');
  expect(html).toContain('rel="noopener noreferrer"');
});

it.each([
  ["HTTP 404 Not Found " + url, "File not found (HTTP 404)"],
  ["HTTP 403 fetching " + url, "Access denied (HTTP 403)"],
  ["HTTP error! status: 503", "Request failed (HTTP 503)"],
  [url + " fetch returned status 200, expected 206", "byte-range requests"],
  ["Invalid TBI header", "Invalid TBI header"],
  ["Request timed out after 15 seconds.", "timed out"],
])("preserves a known error without suggesting CORS (%s)", (message, expected) => {
  const html = placeholder(new Error(message));
  expect(html).toContain(expected);
  expect(html).not.toContain("CORS");
  expect(html).not.toContain("private");
  expect(html).toContain("Retry");
});

it.each([LOCAL_FILE_REQUIRED, LOCAL_TEXT_FILE_REQUIRED])("skips retry for detached local files (%s)", message => {
  const html = placeholder(new Error(message), 720);
  expect(html).toContain(message);
  expect(html).not.toMatch(/Retry|CORS/);
  expect(placeholder(new Error(message))).toContain("Re-add the local file");
});
