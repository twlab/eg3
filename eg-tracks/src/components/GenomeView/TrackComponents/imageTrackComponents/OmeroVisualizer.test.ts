import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import OpenInterval from "../../../../models/OpenInterval";
import TrackModel from "../../../../models/TrackModel";
import OmeroHtmlVisualizer from "./OmeroHtmlVisualizer";
import { OmeroSvgVisualizer } from "./OmeroSvgVisualizer";

const props = {
  data: [{ images: [{ imageId: "100" }] }],
  trackModel: new TrackModel({ type: "omeroidr", name: "IDR" }),
  viewWindow: new OpenInterval(0, 400),
  width: 400,
  height: 80,
  thumbnailHeight: 80,
  imageAspectRatio: 1,
  layoutModel: null,
  onSetImageInfo: vi.fn(),
  isThereG3dTrack: false,
};

describe("OMERO images", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the full image when there is no tooltip or layout host", () => {
    const html = renderToStaticMarkup(createElement(OmeroHtmlVisualizer, props));
    expect(html).toContain('href="https://idr.openmicroscopy.org/webclient/render_image/100/"');
    expect(html).toContain('aria-label="View larger image 100"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("uses the configured OMERO endpoint and image suffix", () => {
    const trackModel = new TrackModel({ type: "omeroidr", name: "IDR region" });
    trackModel.apiConfig = {
      imageUrl: "https://example.org/render_image_region",
      imageUrlSuffix: "0/0/?tile=8,0,0,1024,1024",
    };
    const html = renderToStaticMarkup(createElement(OmeroHtmlVisualizer, { ...props, trackModel }));
    expect(html).toContain('href="https://example.org/render_image_region/100/0/0/?tile=8,0,0,1024,1024"');
  });

  it("uses the host layout callback when opening an image in a panel", () => {
    const onSetLayout = vi.fn();
    const track = new OmeroHtmlVisualizer({ ...props, onSetLayout });
    track.newPanelWithImage("100", "https://example.org/image", "", "https://example.org/details");
    expect(onSetLayout.mock.calls[0][0].layout.children[1].children[0].config.imageId).toBe("100");
  });

  it("reads thumbnail data from the JSON body of a fetch response", async () => {
    const image = "data:image/png;base64,iVBORw0KGgo=";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ "100": image })));
    const track = new OmeroSvgVisualizer({
      ...props,
      trackModel: { apiConfig: { thumbnailData: "https://example.org/thumb" } },
    });
    await expect(track.fetchImageData("100")).resolves.toBe(image);
  });

  it("keeps a failed thumbnail request on the configured image host", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetch);
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const track = new OmeroSvgVisualizer({
        ...props,
        trackModel: { apiConfig: { thumbnailUrl: "https://images.example.org/thumb" } },
      });
      await expect(track.fetchImageData("sample/1")).resolves.toBeUndefined();
      expect(fetch.mock.calls).toEqual([["https://images.example.org/thumb/sample%2F1/"]]);
    } finally {
      warn.mockRestore();
    }
  });
});
