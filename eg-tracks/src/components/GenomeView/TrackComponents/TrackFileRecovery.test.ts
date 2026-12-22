import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { LocalFileRecoveryContext } from "../../../lib/LocalFileRecoveryContext";
import TrackModel from "../../../models/TrackModel";
import type { TrackProps } from "../../../models/trackModels/trackProps";
import TrackRow from "./TrackFactory";

vi.mock("../TrackManager", () => ({}));

function render(trackModel: TrackModel, recover: ((id: string) => React.ReactNode) | null) {
  // No data, fetch status, or error has arrived yet.
  const props = {
    id: trackModel.id, trackModel, windowWidth: 320, legendWidth: 120,
    trackManagerState: { current: { caches: {} } }, messageData: {},
    metaSets: { terms: ["sample"] },
  } as TrackProps;
  return renderToStaticMarkup(createElement(LocalFileRecoveryContext.Provider,
    { value: recover }, createElement(TrackRow, props)));
}

it.each(["bed", "bigwig", "bam", "refbed", "vcf", "hic"])(
  "shows a usable %s recovery row before any data is fetched", type => {
    const data = new File([], "track");
    const model = new TrackModel({
      id: 12, type, name: data.name, label: "Original label", flip: true, fileObj: data,
      metadata: { sample: "Sample" }, isText: type === "bed",
      files: ["bam", "refbed", "vcf"].includes(type) ? [data, new File([], "index")] : [],
    });
    const track = new TrackModel(JSON.parse(JSON.stringify(model)));
    const recover = vi.fn(() => createElement("button", null, "Choose files"));
    const html = render(track, recover);
    expect(recover).toHaveBeenCalledWith("12");
    expect(html).toContain("Original label");
    expect(html).toContain("Choose files");
    // A 320px viewport with one metadata column leaves 305px for recovery.
    const placement = html.match(/data-eg-local-file-recovery="".*?style="([^"]+)"/)?.[1];
    expect(placement).toContain("width:305px");
    expect(placement).toContain("align-items:center");
    expect(placement).toContain("justify-content:center");
    expect(placement).toContain("text-align:center");
    expect(html).toContain('data-metadata-term="sample"');
    expect(html).toContain('aria-busy="false"');
    expect(html).not.toMatch(/data-track-flipped|eg-track-spinner/);
  },
);

it("shows one compact loading indicator before the first track response", () => {
  const track = new TrackModel({ id: "signal", type: "bigwig", name: "Signal" });
  const html = render(track, null);
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('aria-label="Loading Signal"');
  expect(html.match(/class="eg-track-spinner"/g)).toHaveLength(1);
  expect(html).not.toMatch(/Loading View|Getting Data|data-slot="skeleton"/);
});

it("keeps normal rendering without a callback, for an unavailable row, or for a live or remote track", () => {
  const file = new File([], "signal");
  const model = new TrackModel({ id: "test", type: "bigwig", name: "Signal", fileObj: file });
  const detached = new TrackModel(JSON.parse(JSON.stringify(model)));
  expect(render(detached, null)).not.toContain("data-eg-local-file-recovery");
  expect(render(detached, () => null)).not.toContain("data-eg-local-file-recovery");
  const recover = vi.fn();
  render(model, recover);
  render(new TrackModel({ ...model, fileObj: undefined, files: [file] }), recover);
  render(new TrackModel({ ...model, fileObj: undefined, files: new Blob() }), recover);
  render(new TrackModel({ ...detached, files: [file] }), recover);
  render(new TrackModel({ ...detached, url: "https://example.org/signal.bw" }), recover);
  expect(recover).not.toHaveBeenCalled();
  const arrayOnly = new TrackModel({ ...detached, fileObj: undefined, files: [detached.fileObj] });
  render(arrayOnly, recover);
  expect(recover).toHaveBeenCalledWith("test");
});
