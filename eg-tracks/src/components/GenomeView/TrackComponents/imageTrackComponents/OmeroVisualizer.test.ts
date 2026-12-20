import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import OpenInterval from "../../../../models/OpenInterval";
import TrackModel from "../../../../models/TrackModel";
import { displayModeComponentMap, formatDataByType } from "../displayModeComponentMap";
import OmeroHtmlVisualizer from "./OmeroHtmlVisualizer";
import { MicroscopyPane, type MicroscopyImage } from "./Microscopy";
import { OmeroSvgVisualizer } from "./OmeroSvgVisualizer";

vi.mock("../../TrackManager", () => ({}));

const props = {
  data: [{ images: [{ imageId: "100" }] }],
  trackModel: new TrackModel({ type: "omeroidr", name: "IDR" }),
  viewWindow: new OpenInterval(0, 400),
  width: 400,
  height: 80,
  thumbnailHeight: 80,
  imageAspectRatio: 1,
};

describe("OMERO images", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses visible cached placements when the raw draw data is empty, including after a pan", () => {
    const placement = (start: number, end: number, imageId: string) => ({
      feature: { images: [{ imageId }] },
      xSpan: { start, end },
    });
    const placements = [
      placement(100, 200, "left"),
      placement(220, 310, "373956"),
      placement(270, 340, "898245"),
      placement(299, 310, "898245"),
      placement(380, 410, "645000"),
      placement(400, 500, "right"),
    ];
    const render = (start: number) => renderToStaticMarkup(displayModeComponentMap.full({
      trackModel: props.trackModel,
      trackState: { visWidth: 600, viewWindow: { start, end: start + 200 } },
      placeFeature: { placements: { placements } },
      formattedData: [],
      configOptions: { imageHeight: [80], imageAspectRatio: 1 },
    }));
    const html = render(200);
    expect(html).toContain("margin-left:200px;width:200px;height:162px");
    expect(html.match(/View larger image \w+/g)).toEqual([
      "View larger image 373956", "View larger image 898245", "View larger image 645000",
    ]);
    const panned = render(350);
    expect(panned).toContain("margin-left:350px;width:200px;height:80px");
    expect(panned.match(/View larger image \w+/g)).toEqual([
      "View larger image 645000", "View larger image right",
    ]);
  });

  it("also draws image records from a cache entry without precomputed placements", () => {
    const dataCache = formatDataByType([{
      chr: "chr7", start: 27132611, end: 27135615,
      3: JSON.stringify([{ imageId: "373956", details: { "Gene Symbol": "HOXA1" } }]),
    }], "omeroidr");
    const html = renderToStaticMarkup(displayModeComponentMap.full({
      trackModel: props.trackModel,
      trackState: { visWidth: 400 },
      formattedData: [{ dataCache }],
      configOptions: { imageHeight: [80], imageAspectRatio: 1 },
    }));
    expect(html).toContain("HOXA1 · #373956");
  });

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

  it("opens a linked image with the configured endpoints and escaped image ID", () => {
    const open = vi.fn<(image: MicroscopyImage) => void>();
    const trackModel = new TrackModel({ type: "omeroidr", name: "IDR" });
    trackModel.id = 4;
    trackModel.apiConfig = {
      thumbnailUrl: "https://example.org/thumb",
      imageUrl: "https://example.org/full",
      imageUrlSuffix: "0/0/",
      detailUrl: "https://example.org/view",
    };
    const track = new OmeroHtmlVisualizer({
      ...props,
      trackModel,
      data: [{ images: [{ imageId: "sample/1", details: { "Gene Symbol": "HOXA1" } }] }],
    });
    track.context = open;
    const click = track.render().props.children[0].props.onClick;
    const event = { button: 0, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    click(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith({
      imageId: "sample/1",
      trackId: 4,
      thumbnailUrl: "https://example.org/thumb/sample%2F1/",
      imageUrl: "https://example.org/full/sample%2F1/0/0/",
      detailUrl: "https://example.org/view/sample%2F1/",
      label: "HOXA1 · #sample/1",
    });
    const html = renderToStaticMarkup(createElement(MicroscopyPane, { image: open.mock.calls[0][0] }));
    expect(html).toContain('src="https://example.org/full/sample%2F1/0/0/"');
    expect(html).toContain('href="https://example.org/view/sample%2F1/"');
    expect(html).toContain('aria-label="Fit image to pane"');
  });

  it("leaves modified and standalone clicks to the browser", () => {
    const open = vi.fn();
    const track = new OmeroHtmlVisualizer(props);
    track.context = open;
    const click = track.render().props.children[0].props.onClick;
    const event = { button: 0, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    for (const key of ["metaKey", "ctrlKey", "altKey", "shiftKey", "defaultPrevented"]) {
      click({ ...event, [key]: true });
    }
    click({ ...event, button: 1 });
    track.context = null;
    track.render().props.children[0].props.onClick(event);
    expect(open).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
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
