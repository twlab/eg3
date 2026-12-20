import { describe, expect, it } from "vitest";
import { indexLoadedTracks, searchHubs, trackKey } from "./publicHubSearch";

const hub = {
  name: "Cardiac atlas", genome: "hg38", collection: "Human tissues",
  url: "https://example.org/heart.json", description: { samples: ["ventricle", "atrium"] },
};
const track = {
  name: "sample001", type: "bigwig", datahub: hub.name, id: 1, isSelected: false,
  options: { label: "Heart signal" }, url: "https://example.org/signal.bw",
  metadata: { Sample: ["tissue", { name: "Ventricle" }], Assay: "H3K27ac", Replicate: 3 },
};

describe("WashU public hub search", () => {
  it("matches all words across directory fields, without using track data", () => {
    expect(searchHubs([hub], "  HUMAN hg38   atrium cardiac  ")).toEqual([hub]);
    expect(searchHubs([hub], "heart.json mouse")).toEqual([]);
    expect(searchHubs([hub], "H3K27ac")).toEqual([]);
  });

  it("finds loaded tracks by label, name, hub, genome, type and nested metadata", () => {
    const search = indexLoadedTracks([track], "hg38");
    expect(search("heart SAMPLE001 bigwig hg38 atlas ventricle h3k27ac 3")).toEqual([track]);
    expect(search("heart hg19")).toEqual([]);
    expect(search("heart liver")).toEqual([]);
  });

  it("keeps alternate hub names searchable and distinguishes assemblies and source files", () => {
    const other = { ...track, datahub: "Development" };
    const mouse = { ...track, metadata: { genome: "mm10" } };
    const second = { ...track, url: "https://example.org/second.bw" };
    const search = indexLoadedTracks([track, other, mouse, second], "hg38");
    expect(search("heart")).toEqual([track, mouse, second]);
    expect(search("development")).toEqual([other]);
    expect(trackKey(track, "hg38")).toBe(trackKey(other, "hg38"));
    expect(trackKey(mouse, "hg38")).not.toBe(trackKey(track, "hg38"));
    expect(trackKey({ ...track, url: "" }, "hg38"))
      .not.toBe(trackKey({ ...track, url: "", name: "another" }, "hg38"));
  });
});
