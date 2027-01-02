import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, expect, it, vi } from "vitest";
import { localCopy } from "./openOnlineSession";
import type { AppDispatch } from "./redux/createStore";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { prepareSessionRestore, readSessionBackup, writeSessionBackup } from "./sessionBackup";
import { sessionPosition } from "./sessionPosition";

vi.mock("./openOnlineSession", () => ({ localCopy: vi.fn() }));
const dispatch = vi.fn() as unknown as AppDispatch;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(localCopy).mockImplementation(async (_, view) => {
    if (view.customGenome) throw new Error("Genome not installed");
    return { ...view, id: crypto.randomUUID() };
  });
});

const row = (id: string, changes: Partial<BrowserSession> = {}): BrowserSession => ({
  id, title: "Study", createdAt: 1, updatedAt: 2, genomeId: "hg38", bundleId: "secret-bundle",
  viewRegion: "chr1:101-200", overrideViewRegion: null, userViewRegion: "chr6:31502001-31505200",
  tracks: [{ id: "signal", name: "Signal", type: "bigwig", url: "https://example.org/read.bw",
    metadata: { tissue: "brain" }, isSelected: false }],
  metadataTerms: ["tissue"], highlights: [{ tag: "peak", color: "red", start: 4, end: 10, display: true }],
  regionSets: [], selectedRegionSet: null, ...changes,
});
const archive = (bytes: BlobPart) => new File([bytes], "sessions.zip");
const unpack = async (zip: Blob) => unzipSync(new Uint8Array(await zip.arrayBuffer()));

it("saves numbered, portable JSON files and previews each view without opening a genome", async () => {
  const first = row("first", {
    title: "../cells/β",
    pangenome: { graph: "hprc-2.1", assembly: "hg38", position: "chr6:31502001-31505200",
      lanes: ["HG00438#2"], mode: "tube", layers: ["rna"], overlay: true },
  });
  const set: BrowserSession["regionSets"][number] = {
    id: "genes", name: "Genes", genomeName: "hg38",
    flankingStrategy: { type: 0, upstream: 0, downstream: 0 },
    features: [{ name: "chr1", locus: { chr: "chr1", start: 100, end: 200 }, strand: "-" }],
  };
  const second = row("second", {
    regionSets: [set], selectedRegionSet: set, userViewRegion: null,
    regionSetMemory: { genome: { position: "chr8:1-99", highlights: [] }, sets: [] },
  });
  const blob = await writeSessionBackup([first, second]);
  const members = await unpack(blob);
  expect(Object.keys(members).sort()).toEqual(["manifest.json", "session-001.json", "session-002.json"]);
  expect(JSON.parse(strFromU8(members["manifest.json"]))).toMatchObject({
    format: "eg3-session-backup", version: 1, count: 2,
  });
  expect(await blob.text()).not.toMatch(/secret-bundle|regionSetMemory|chr8:1-99/);
  const preview = await readSessionBackup(archive(blob));
  expect(preview).toHaveLength(2);
  expect(preview[0]).toMatchObject({
    title: first.title, genomeId: "hg38", metadataTerms: ["tissue"], highlights: first.highlights,
    tracks: [{ metadata: { tissue: "brain" } }], pangenome: first.pangenome,
  });
  expect(preview[1]).toMatchObject({ regionSets: [set], selectedRegionSet: set });
  expect(preview.map(sessionPosition)).toEqual([first.userViewRegion, second.viewRegion]);
  expect(preview[0].id).not.toBe(first.id);
  expect(localCopy).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

it("keeps reconnectable placeholders without file contents, online keys or nested credentials", async () => {
  const files = [new File(["private-data"], "reads.gz"), new File(["private-index"], "reads.gz.tbi")];
  const view = row("device");
  view.tracks[0].metadata.editToken = "secret-edit";
  view.tracks.push({ name: "Reads", id: "reads", type: "bed", url: "", fileObj: files[0], files,
    metadata: {}, isSelected: false, options: { nested: { shareToken: "secret-share" } } });
  const backup = await writeSessionBackup([view]);
  expect(await backup.text()).not.toMatch(/private-data|private-index|secret-edit|secret-share|secret-bundle/);
  const [preview] = await readSessionBackup(archive(backup));
  expect(preview.tracks[1].fileObj).toEqual({});
  expect(preview.tracks[1].files).toEqual([{}, {}]);
  expect(view.tracks[1].fileObj).toBe(files[0]);
  expect(view.tracks[0].metadata.editToken).toBe("secret-edit");
});

it("checks externally supplied sessions again and refuses signed track links in either direction", async () => {
  const files = await unpack(await writeSessionBackup([row("original")]));
  const view = row("untrusted");
  view.tracks[0].metadata.accessToken = "secret-key";
  const read = () => readSessionBackup(archive(zipSync({
    ...files, "session-001.json": strToU8(JSON.stringify(view)),
  }, { level: 0 })));
  const [preview] = await read();
  expect(preview.id).not.toBe(view.id);
  expect(JSON.stringify(preview)).not.toMatch(/secret-key|secret-bundle/);
  view.tracks[0].url += "?X-Amz-Signature=private";
  await expect(writeSessionBackup([view])).rejects.toThrow(/credentials/);
  await expect(read()).rejects.toThrow();
});

it("bounds session count and file size before reading the archive", async () => {
  await expect(writeSessionBackup(Array(301).fill(row("large")))).rejects.toThrow(/300/);
  await expect(readSessionBackup({ size: 16 * 1024 * 1024 + 1 } as File)).rejects.toThrow(/16 MiB/);
});

it("rejects empty selections, damaged ZIPs, unknown versions and incomplete or malformed batches", async () => {
  await expect(writeSessionBackup([])).rejects.toThrow();
  await expect(prepareSessionRestore(dispatch, [], [])).rejects.toThrow();
  const blob = await writeSessionBackup([row("one"), row("two")]);
  await expect(readSessionBackup(archive(blob.slice(0, -1)))).rejects.toThrow();
  const files = await unpack(blob);
  const repack = (entries: typeof files) => readSessionBackup(archive(zipSync(entries, { level: 0 })));
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  await expect(repack({ ...files, "manifest.json": strToU8(JSON.stringify({ ...manifest, version: 2 })) }))
    .rejects.toThrow();
  await expect(repack({ ...files, "session-002.json": strToU8("{") })).rejects.toThrow();
  await expect(repack({ ...files, "session-002.json": strToU8("{}") })).rejects.toThrow();
  for (const invalid of [{ highlights: [null] }, { regionSets: [{ name: "x", features: [] }] },
    { regionSets: [{ name: "x", genomeName: "hg38", features: [null] }] },
    { overrideViewRegion: { coordinate: {} } }, { tracks: [{ name: "A", tracks: [null] }] }]) {
    const json = JSON.stringify({ ...row("bad"), ...invalid });
    await expect(repack({ ...files, "session-002.json": strToU8(json) })).rejects.toThrow();
  }
  delete files["session-002.json"];
  await expect(repack(files)).rejects.toThrow();
  expect(localCopy).not.toHaveBeenCalled();
});

it("prepares independent copies with distinct titles even when the library and both rows share a name", async () => {
  const existing = [row("original")];
  const preview = await readSessionBackup(archive(await writeSessionBackup([row("one"), row("two")])));
  const copies = await prepareSessionRestore(dispatch, preview, existing);
  expect(copies).toHaveLength(2);
  expect(new Set([...existing, ...copies].map(item => item.title)).size).toBe(3);
  expect(new Set([...existing, ...copies].map(item => item.id)).size).toBe(3);
  expect(copies.every(item => !item.bundleId)).toBe(true);
  expect(preview.map(item => item.title)).toEqual(["Study", "Study"]);
  expect(existing).toEqual([row("original")]);
  expect(dispatch).not.toHaveBeenCalled();
});

it("does not insert the first copy when another assembly is missing", async () => {
  const custom = row("custom", { customGenome: true, genomeId: "local", chromosomes: [{ name: "chr1", length: 1000 }],
    userViewRegion: null });
  const preview = await readSessionBackup(archive(await writeSessionBackup([row("one"), custom])));
  await expect(prepareSessionRestore(dispatch, preview, [])).rejects.toThrow(/custom genome/);
  expect(localCopy).toHaveBeenCalledTimes(2);
  expect(dispatch).not.toHaveBeenCalled();
});
