import { expect, it } from "vitest";
import { eligibleGraph, publicTracks, restoreTracks, type PublicTrack } from "./publicTracks";
import type { CustomSignal } from "./plot/customSignal";

const lanes = ["HG00438#1", "HG00438#2"];
const root = "https://my-data.s3.us-east-2.amazonaws.com/tracks/";
const bed = { lane: lanes[0], format: "bed", url: root + "first%20path.bed" } as const;
const bb = { lane: lanes[1], format: "bigbed", url: root + "second.bb" } as const;
const bw = { lane: lanes[1], format: "bigwig", url: root + "signal.bw" } as const;
const peaks: PublicTrack = { name: "Peaks", inputs: [bed, bb] };
const signal: PublicTrack = { name: "RNA", inputs: [bw] };

function privatePair(input: string | File): CustomSignal {
  return {
    id: "custom-13", name: "Private pair", visible: true,
    inputs: new Map<string, { format: "bed"; input: File | string }>([
      [lanes[0], { format: "bed", input: bed.url }],
      [lanes[1], { format: "bed", input }],
    ]),
  };
}

it("rebuilds fresh path-keyed tracks and preserves formats and assignments across path swaps", () => {
  const tracks = restoreTracks(JSON.parse(JSON.stringify([peaks, signal])), lanes);
  expect(tracks.map(track => track.id)).toEqual(["custom-1", "custom-2"]);
  expect(tracks.every(track => track.visible)).toBe(true);
  expect(tracks[1].inputs.get(lanes[1])).toEqual({ format: bw.format, input: bw.url });
  expect(publicTracks(tracks, lanes)).toEqual([peaks, signal]);
  expect(publicTracks(tracks, lanes.slice().reverse())).toEqual([{ ...peaks, inputs: [bb, bed] }, signal]);
  expect(publicTracks(tracks, [lanes[0]])).toEqual([{ ...peaks, inputs: [bed] }]);
  expect(restoreTracks([], lanes)).toEqual([]);
});

it("leaves out hidden, local and partially private active tracks, including their names", () => {
  const tracks = restoreTracks([peaks, signal], lanes);
  tracks[1].visible = false;
  tracks.push(privatePair(new File(["abc"], "private.bed")), privatePair(root + "signed.bed?key=secret"));
  expect(publicTracks(tracks, lanes)).toEqual([peaks]);
});

it("applies the same public URL filter before sharing and restoring, with no URL in errors", () => {
  const graph = root + "graph%20v2.gbz.db";
  const index = root + "graph.pathindex.db";
  expect(eligibleGraph({ url: graph })).toBe(true);
  expect(eligibleGraph({ url: graph, indexUrl: index })).toBe(true);
  expect(eligibleGraph({ url: graph, indexUrl: graph.replace(".com/", ".com:443/") })).toBe(false);
  const rejected = [
    "file:///data.bed", "http://example.org/t", "s3://test-bucket/t", "https://user:secret@example.org/t",
    "https://127.1/t", "https://[::1]/t", "https://10.0.1.2/t", "https://foo.localhost/t", "https://host/t",
    "https://lab.internal/t", "https://lab.home.arpa/t", "https://lab.lan/t", "https://lab.local/t",
    "https://example.org:8080/t", "https://example.org/", root + "../test", root + "a?token=secret",
    root + "a#secret", root + "a%3Fkey%3Dsecret", root + "a%253Fsecret", root + "a%40secret",
    root + "a\\secret", root + "a\nsecret", root + "a".repeat(2048),
  ];
  for (const url of rejected) {
    expect(eligibleGraph({ url, indexUrl: index })).toBe(false);
    expect(eligibleGraph({ url: graph, indexUrl: url })).toBe(false);
    expect(publicTracks([privatePair(url)], lanes)).toEqual([]);
    expect(() => restoreTracks([{ name: "Peaks", inputs: [{ ...bed, url }] }], lanes))
      .toThrow(/^Invalid shared pangenome tracks\.$/);
  }
});

it("rejects mismatched, ambiguous or unrecognized link data before accepting any tracks", () => {
  const eight = Array.from({ length: 8 }, (_, i) => ({ ...signal, name: "Signal " + i }));
  expect(restoreTracks(eight, lanes)).toHaveLength(8);
  for (const invalid of [
    null, {}, [null], [...eight, peaks], [peaks, { ...signal, name: "peaks" }],
    ...["", "a".repeat(41), " Test", "a\nb"].map(name => [{ ...peaks, name }]),
    [{ ...peaks, visible: false }], [{ ...signal, inputs: [{ ...bw, private: true }] }],
    ...[null, [], [null], [bed, bed], [bed, bw], [{ ...bb, format: "bam" }], [{ ...bed, lane: "other" }]]
      .map(inputs => [signal, { ...peaks, inputs }]),
  ]) expect(() => restoreTracks(invalid, lanes)).toThrow(/Invalid shared/);
});
