import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import { localHubTracks } from "../localHub";
import { interval, openingRegion, portableGenome, projectTrack } from "./model";
import { samePublicFasta } from "../savedPublicFasta";
import { readArchive, writeArchive } from "./archive";
import { openProject, packProject } from "./project";

const progress = () => {};
const example = new File([
  readFileSync(new URL("../../../../docs/docs/use-the-browser/img/example.eg3.zip", import.meta.url)),
], "example.eg3.zip");

it("the guide example works as a project and as an extracted local hub", async () => {
  const { genome, region, tracks } = await openProject(example, progress);
  expect(genome.id).toBe("example");
  expect(genome).not.toHaveProperty("publicFasta");
  expect(region).toBe("chr1:1-100000");
  expect(tracks.map(t => t.label)).toEqual(["Curated genes", "Second release"]);
  const files = await readArchive(example);
  const result = localHubTracks(JSON.parse(await files.get("hub.config.json")!.text()), [...files.values()]);
  expect(result.warning).toBe("");
  const sources = searchSources(result.tracks, genome.id);
  expect(sources.map(s => s.label)).toEqual(tracks.map(t => t.label));
  expect(sources.every(s => !!s.local)).toBe(true);
});

it("keeps local data, display properties, bands, and the current interval separate from the default", async () => {
  const { genome, tracks } = await openProject(example, progress);
  const secret = "https://private.example/test";
  const cytobands = { chr1: [{ chrom: "chr1", name: "q1", chromStart: 0, chromEnd: 100, gieStain: "gpos50" }] };
  const first = { ...tracks[0], flip: true, options: { color: "#123abc", height: 35, searchIndex: secret } };
  const second = { ...tracks[1], label: first.label, files: tracks[1].files.map((f, i) => new File([f], first.files[i].name)) };
  const region = "chr2:10001-30000";
  const archive = await packProject({
    genome: { ...genome, cytobands, twoBitURL: secret, publicHubList: [secret], defaultTracks: [{ url: secret }] },
    region, tracks: [first, second],
  }, progress);
  expect(await archive.text()).not.toContain(secret);
  const copy = await openProject(new File([archive], "copy.zip"), progress);
  expect(copy.genome).toMatchObject({ cytobands, defaultRegion: genome.defaultRegion });
  expect(copy.region).toBe(region);
  expect(copy.tracks[0]).toMatchObject({ flip: true, options: { color: "#123abc", height: 35 } });
  expect(copy.tracks[1].label).toBe(first.label);
  expect(new Set(copy.tracks.flatMap(t => t.files.map(f => f.name))).size).toBe(6);
  for (const [i, track] of copy.tracks.entries()) {
    expect(await track.files[0].arrayBuffer()).toEqual(await tracks[i].files[0].arrayBuffer());
  }
});

const publicFasta = {
  url: "s3://genomes-public/reference.fa.gz",
  fai: "https://indexes.example.org/genome.fai",
  gzi: "https://indexes.example.org/genome.gzi",
};

it("round-trips only public FASTA links in genome.json and previews the ZIP without network access", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
  try {
    const project = await openProject(example, progress);
    project.genome.publicFasta = publicFasta;
    const zip = new File([await packProject(project, progress)], "reference.zip");
    const files = await readArchive(zip);
    expect(JSON.parse(await files.get("genome.json")!.text()).publicFasta).toEqual(publicFasta);
    expect(JSON.parse(await files.get("project.json")!.text()).version).toBe(1);
    for (const key of ["project.json", "hub.config.json"]) {
      expect(await files.get(key)!.text()).not.toContain("publicFasta");
    }
    expect((await openProject(zip, progress)).genome.publicFasta).toEqual(publicFasta);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it("rejects a signed index in either an outgoing or an incoming ZIP", async () => {
  const project = await openProject(example, progress);
  project.genome.publicFasta = { ...publicFasta, gzi: publicFasta.gzi + "?token=secret" };
  await expect(packProject(project, progress)).rejects.toThrow(/public/i);
  const files = await readArchive(example);
  files.set("genome.json", new File([JSON.stringify(project.genome)], "genome.json"));
  const zip = new File([await writeArchive(files)], "edited.zip");
  await expect(openProject(zip, progress)).rejects.toThrow(/public/i);
});

it("detects a changed FASTA or index between preview and opening an existing assembly", () => {
  expect(samePublicFasta(undefined, undefined)).toBe(true);
  expect(samePublicFasta(publicFasta, { ...publicFasta })).toBe(true);
  expect(samePublicFasta(publicFasta, undefined)).toBe(false);
  for (const key of ["url", "fai", "gzi"]) {
    expect(samePublicFasta(publicFasta, { ...publicFasta, [key]: "https://example.org/new" })).toBe(false);
  }
});

it("filters out remote, placeholder, missing-index and other-genome tracks", async () => {
  const { genome, tracks: [{ files }] } = await openProject(example, progress);
  const local = { type: "refbed", files, fileObj: files[0], label: "Demo" };
  expect(projectTrack(local, genome)?.label).toBe("Demo");
  const named = { ...genome, name: "Local sample" };
  for (const assembly of [named.name, named.id]) {
    expect(projectTrack({ ...local, metadata: { genome: assembly } }, named)?.label).toBe("Demo");
  }
  expect(projectTrack({ ...local, genome: "another" }, genome)).toBeUndefined();
  expect(projectTrack({ ...local, files: files.slice(0, 2) }, genome)).toBeUndefined();
  expect(projectTrack(JSON.parse(JSON.stringify(local)), genome)).toBeUndefined();
  expect(projectTrack({ type: "refbed", url: "https://example.com/data.gz",
    options: { searchIndex: "https://example.com/names.gz" } }, genome)).toBeUndefined();
});

it("rejects incomplete, redirected, unexpected and future project members", async () => {
  const files = await readArchive(example);
  async function changed(key: string, data?: unknown) {
    const copy = new Map(files);
    if (data) copy.set(key, new File([JSON.stringify(data)], key));
    else copy.delete(key);
    return openProject(new File([await writeArchive(copy)], "edited.zip"), progress);
  }
  await expect(changed("project.json")).rejects.toThrow(/single gene track ZIP/);
  await expect(changed("track-002.refbed.gz.names.tsv.gz")).rejects.toThrow(/Missing track-002/);
  await expect(changed("project.json", { format: "eg3-genome-project", version: 2 })).rejects.toThrow(/version 1/);
  await expect(changed("hub.config.json", [{ type: "refbed", filename: "https://example.org/x" }])).rejects.toThrow(/local refBed/);
  await expect(changed("extra", {})).rejects.toThrow(/Unexpected/);
});

it("validates chromosome IDs, band boundaries and single-interval fallback", () => {
  const chromosomes = [{ name: "chr1", length: 125000 }];
  const genome = { id: "demo", name: "demo", chromosomes, defaultRegion: "chr1:1-150" };
  expect(interval("chr1:2,000-125,000", chromosomes)).toBe("chr1:2000-125000");
  for (const r of ["chr1:0-1", "chr1:1-125001", "chr1:1-chr2-10", "chr1:2-1", "chr1:0.1-22"]) {
    expect(interval(r, chromosomes)).toBeUndefined();
    expect(() => portableGenome({ ...genome, defaultRegion: r })).toThrow();
  }
  expect(openingRegion(genome)).toBe(genome.defaultRegion);
  expect(openingRegion({ ...genome, defaultRegion: "" })).toBe("chr1:1-100000");
  expect(() => portableGenome({ ...genome, id: "constructor" })).toThrow();
  expect(() => portableGenome({ ...genome, chromosomes: [...chromosomes, ...chromosomes] })).toThrow();
  expect(() => portableGenome({ ...genome, cytobands: { chr1: [{ chrom: "chr1", chromStart: -1 }] } })).toThrow();
});
