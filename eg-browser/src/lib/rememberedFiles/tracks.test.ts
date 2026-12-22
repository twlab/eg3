import { ActionCreators } from "redux-undo";
import { expect, it, vi } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import { localHubTracks } from "../localHub";
import { createAppStore } from "../redux/createStore";
import {
  type BrowserSession, restoreLocalFiles, selectCurrentSession, setCurrentSession,
  updateCurrentSession, upsertSession,
} from "../redux/slices/browserSlice";
import { shareableView } from "../shareableView";
import { missingGroups, placeholderKeys, restoreTracks, sessionKey, trackGroups } from "./tracks";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => "session",
  TOGGLE_TOOLS: new Set(),
  ACTION_TOOLS: new Set(),
}));

const file = (name: string) => new File(["local content"], name);
const reload = (session: BrowserSession): BrowserSession => JSON.parse(JSON.stringify(session));
const view = (...tracks: ITrackModel[]): BrowserSession => ({
  id: "session", createdAt: 1, updatedAt: 2, genomeId: "demo", bundleId: null, title: "",
  viewRegion: null, userViewRegion: null, overrideViewRegion: null, tracks,
  highlights: [], metadataTerms: [], regionSets: [], selectedRegionSet: null,
});
const text: ITrackModel = {
  name: "sample.bed", id: "text", type: "bed", isText: true, fileObj: file("sample.bed"),
  metadata: {}, url: "", isSelected: false,
};
const refBed = [file("genes.gz"), file("genes.gz.tbi"), file("genes.gz.names.tsv.gz")];
const [genes, reads, signal] = localHubTracks([
  { type: "refBed", filename: "genes.gz", name: "Demo genes", label: "Transcripts" },
  { type: "bam", filename: "reads.bam" },
  { type: "bigWig", filename: "sample.bw" },
], [...refBed, file("reads.bam.bai"), file("reads.bam"), file("sample.bw")])
  .tracks.map((track, id) => ({ ...track, id: "track-" + id }));

it("reconnects text, signal and indexed hub tracks after reload, including refBed search", () => {
  const session = view(text, genes, reads, signal);
  const groups = trackGroups(session);
  expect(groups.map(group => [group.label, group.files.length])).toEqual([
    ["sample.bed", 1], ["Transcripts", 3], ["reads.bam", 2], ["sample.bw", 1],
  ]);
  const loaded = reload(session);
  expect(placeholderKeys(loaded)).toEqual(groups.map(group => group.key));
  const tracks = restoreTracks(loaded, groups);
  expect(tracks[0].fileObj).toBe(text.fileObj);
  expect(tracks[0].files).toBeUndefined();
  expect(tracks[2].fileObj).toBe(reads.fileObj);
  expect(tracks[3].files).toEqual([]);
  const source = searchSources(tracks, "demo")[0];
  expect(source.local?.data).toBe(refBed[0]);
  expect(source.local?.index).toBe(refBed[1]);
  expect(source.local?.names).toBe(refBed[2]);
  expect(placeholderKeys(view(...tracks))).toEqual([]);
  expect(shareableView(view(...tracks)).tracks).toEqual([]);
  expect(reload(view(...tracks))).toEqual(loaded);
});

it("uses row identity, preserving order and edits and skipping removed or already reopened files", () => {
  const second = { ...text, id: "second", fileObj: file(text.name) };
  const session = view(text, second, reads, genes);
  const groups = trackGroups(session);
  const [first, next] = reload(session).tracks;
  const edited = { ...next, flip: true, options: { label: "Second sample", height: 80 } };
  const loaded = view(genes, edited, first);
  const tracks = restoreTracks(loaded, groups);
  expect(tracks).toHaveLength(3);
  expect(tracks[0]).toBe(genes);
  expect(tracks[1]).toMatchObject(edited);
  expect(tracks[1].fileObj).toBe(second.fileObj);
  expect(tracks[2].fileObj).toBe(text.fileObj);
  expect(restoreTracks(view(...tracks), groups)[1]).toBe(tracks[1]);
});

it("excludes remote and composite tracks, non-File blobs and broken file groups", () => {
  const session = view(
    { ...text, url: "https://example.org/data.bed" }, { ...text, indexUrl: "https://example.org/data.tbi" },
    { ...text, tracks: [genes] }, { ...text, fileObj: new Blob() },
    { ...genes, files: [refBed[0], file("other.tbi")] }, { ...genes, id: "other", fileObj: file("other.gz") },
  );
  expect(trackGroups(session)).toEqual([]);
  expect(placeholderKeys(session)).toEqual([]);
});

it("skips stale rows, incomplete groups and mismatched sidecars without replacing any live file", () => {
  const [group] = trackGroups(view(genes));
  const loaded = reload(view(genes));
  const validate = missingGroups(loaded).get(group.key)!;
  expect(validate(refBed)).toBe(true);
  for (const files of [refBed.slice(0, 2), [...refBed.slice(0, 2), file("other.names.tsv.gz")]]) {
    expect(validate(files)).toBe(false);
    expect(restoreTracks(loaded, [{ ...group, files }])).toBe(loaded.tracks);
  }
  const [row] = loaded.tracks;
  for (const track of [
    { ...row, name: "other" }, { ...row, type: "bam" }, { ...row, id: "replaced" },
    { ...row, files: refBed }, { ...row, fileObj: refBed[0] }, { ...row, fileObj: new Blob() },
  ]) {
    const changed = view(track);
    expect(restoreTracks(changed, [group])).toBe(changed.tracks);
  }
});

it("ignores ambiguous duplicate identities and restores data/index arrays together", () => {
  const indexed = { ...genes, fileObj: undefined, files: refBed.slice(0, 2) };
  const [group] = trackGroups(view(indexed));
  const stale = reload(view(indexed, indexed));
  expect(placeholderKeys(stale)).toEqual([]);
  expect(restoreTracks(stale, [group])).toBe(stale.tracks);
  const [track] = restoreTracks(reload(view(indexed)), [group]);
  expect(track.fileObj).toBe(refBed[0]);
  expect(track.files).toEqual(refBed.slice(0, 2));
  expect(searchSources([track], "demo")).toEqual([]);
});

it("applies only to the same active session and preserves timestamps and undo/redo", () => {
  const { store } = createAppStore({ enablePersistence: false });
  const session = view(text, genes);
  const groups = trackGroups(session);
  store.dispatch(upsertSession(reload(session)));
  store.dispatch(setCurrentSession(session.id));
  store.dispatch(ActionCreators.clearHistory());
  const current = () => selectCurrentSession(store.getState())!;
  const before = current();
  for (const edit of [{ id: "other" }, { createdAt: 9 }, { genomeId: "other" }]) {
    store.dispatch(restoreLocalFiles({ sessionKey: sessionKey({ ...session, ...edit }), groups }));
    expect(current()).toBe(before);
  }
  store.dispatch(updateCurrentSession({ tracks: [...before.tracks].reverse() }));
  store.dispatch(ActionCreators.undo());
  const reconnect = restoreLocalFiles({ sessionKey: sessionKey(session), groups });
  store.dispatch(reconnect);
  expect(current().updatedAt).toBe(before.updatedAt);
  expect(current().tracks[0].fileObj).toBe(text.fileObj);
  expect(store.getState().browser.past).toHaveLength(0);
  expect(store.getState().browser.future).toHaveLength(1);
  store.dispatch(updateCurrentSession({ tracks: [...current().tracks].reverse() }));
  store.dispatch(ActionCreators.undo());
  expect(current().tracks[0].fileObj).toBe(text.fileObj);
  store.dispatch(reconnect);
  store.dispatch(ActionCreators.redo());
  expect(current().tracks[0].fileObj).toBe(genes.fileObj);
});
