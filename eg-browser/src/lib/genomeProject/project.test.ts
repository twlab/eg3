import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import { parseAssemblyText } from "@/components/genome-hub/assemblyBuilder";
import { buildAnnotation } from "../annotationBuilder/build";
import { MAX_INDEX_BYTES, type LocalFastaFiles } from "../fastaBytes";
import { MAX_PROJECT_BYTES } from "./limits";
import { localHubTracks } from "../localHub";
import { interval, openingRegion, portableGenome, projectTrack, type Project } from "./model";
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
  await expect(changed("project.json", { format: "eg3-genome-project", version: 3 })).rejects.toThrow(/versions 1 and 2/);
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

function fixture(name: string) {
  return new File([
    readFileSync(new URL("../../../../docs/static/downloads/local/" + name, import.meta.url)),
  ], "confidential-" + name);
}

it("opens the downloadable DNA demo at the guide locus with the example reference", async () => {
  const zip = new File([
    readFileSync(new URL("../../../../docs/docs/use-the-browser/img/demo-genes.eg3.zip", import.meta.url)),
  ], "demo-genes.eg3.zip");
  const { genome, region, tracks, reference } = await openProject(zip, progress);
  expect(genome.id).toBe("demo-genes");
  expect(region).toBe("ctgA:11-85");
  expect(tracks.map(t => t.label)).toEqual(["Example genes"]);
  expect(await reference?.fasta.text()).toBe(await fixture("example.fa").text());
  expect(await reference?.index.text()).toBe(await fixture("example.fa.fai").text());
});

async function withDna(compressed = false) {
  const file = compressed ? "example-bgzf.fa.gz" : "example.fa";
  const reference: LocalFastaFiles = { fasta: fixture(file), index: fixture(file + ".fai") };
  if (compressed) reference.gzi = fixture(file + ".gzi");
  const { chromosomes } = parseAssemblyText(await reference.index.text());
  const { files } = await buildAnnotation({ file: fixture("example.gtf"), chromosomes }, progress);
  const region = "ctgA:1-40";
  const genome = portableGenome({ id: "example", chromosomes, defaultRegion: region });
  const tracks = [{ label: "Genes", files, flip: false, options: {} }];
  return { genome, region, tracks, reference };
}

async function pack(project: Project) {
  return new File([await packProject(project, progress)], "dna.zip");
}

async function reopen(files: Map<string, File>) {
  return openProject(new File([await writeArchive(files)], "edited.zip"), progress);
}

it.each([false, true])("round-trips the local guide reference and genes offline (BGZF %s)", async compressed => {
  const project = await withDna(compressed);
  const name = compressed ? "reference.fa.gz" : "reference.fa";
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
  try {
    const zip = await pack(project);
    expect(await zip.text()).not.toContain("confidential-");
    const files = await readArchive(zip);
    expect(JSON.parse(await files.get("project.json")!.text())).toEqual({
      format: "eg3-genome-project", version: 2, reference: name, region: project.region,
    });
    expect(files.size).toBe(compressed ? 9 : 8);
    const copy = await openProject(zip, progress);
    expect(copy.genome).not.toHaveProperty("publicFasta");
    expect(copy.tracks[0].label).toBe("Genes");
    expect(copy.reference!.fasta.name).toBe(name);
    expect(copy.reference!.index.name).toBe(name + ".fai");
    expect(copy.reference!.gzi?.name).toBe(compressed ? name + ".gzi" : undefined);
    for (const key of ["fasta", "index", "gzi"] as const) {
      expect(await copy.reference![key]?.arrayBuffer()).toEqual(await project.reference[key]?.arrayBuffer());
    }
    delete copy.reference;
    const omitted = await readArchive(await pack(copy));
    expect(omitted.size).toBe(6);
    expect(JSON.parse(await omitted.get("project.json")!.text())).toEqual({
      format: "eg3-genome-project", version: 1, region: project.region,
    });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it("rejects conflicting public and local FASTAs both ways", async () => {
  const project = await withDna();
  const files = await readArchive(await pack(project));
  project.genome.publicFasta = publicFasta;
  await expect(pack(project)).rejects.toThrow(/one FASTA source/);
  files.set("genome.json", new File([JSON.stringify(project.genome)], "genome.json"));
  await expect(reopen(files)).rejects.toThrow(/one FASTA source/);
});

it("only accepts the exact reference set named in version 2", async () => {
  const files = await readArchive(await pack(await withDna(true)));
  for (const suffix of ["", ".fai", ".gzi"]) {
    const copy = new Map(files);
    copy.delete("reference.fa.gz" + suffix);
    await expect(reopen(copy)).rejects.toThrow(/Missing reference.fa.gz/);
  }
  const manifest = JSON.parse(await files.get("project.json")!.text());
  for (const change of [{ reference: undefined }, { reference: "https://example.org/ref" }, { version: 1 }]) {
    const copy = new Map(files);
    copy.set("project.json", new File([JSON.stringify({ ...manifest, ...change })], "project.json"));
    await expect(reopen(copy)).rejects.toThrow(/reference.fa|Version 1/);
  }
  files.set("reference.fa", fixture("example.fa"));
  await expect(reopen(files)).rejects.toThrow(/Unexpected/);
  const v1 = await readArchive(example);
  v1.set("reference.fa", fixture("example.fa"));
  await expect(reopen(v1)).rejects.toThrow(/Unexpected/);
});

it("validates the full plain FASTA, including interior bases and unsorted indexes", async () => {
  const project = await withDna();
  const { reference } = project;
  const reversed = (await reference.index.text()).trim().split("\n").reverse().join("\r\n");
  reference.index = new File([reversed], "reordered.fai");
  const zip = await pack(project);
  const files = await readArchive(zip);
  // A changed, but still valid, nucleotide must fail the archive checksum.
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const position = Buffer.from(bytes).indexOf("AACgtca");
  expect(position).toBeGreaterThan(0);
  bytes[position] = "C".charCodeAt(0);
  await expect(openProject(new File([bytes], "corrupt.zip"), progress)).rejects.toThrow(/damaged/);
  // With a valid checksum the scanner still rejects invalid interior bases.
  const broken = (await reference.fasta.text()).replace("AACgtca", "AAC2tca");
  reference.fasta = new File([broken], "bad.fa");
  await expect(pack(project)).rejects.toThrow(/FASTA line/);
  files.set("reference.fa", reference.fasta);
  await expect(reopen(files)).rejects.toThrow(/FASTA line/);
});

it("rejects a different assembly, a stale .fai, invalid BGZF and a mismatched .gzi", async () => {
  const project = await withDna(true);
  const files = await readArchive(await pack(project));
  const { reference } = project;
  const damaged = new File(["damaged"], "broken");
  const invalidText = new File([new Uint8Array([255])], "binary.fai");
  await expect(pack({ ...project, reference: { ...reference, index: invalidText } })).rejects.toThrow(/UTF-8 FASTA index/);
  await expect(reopen(new Map(files).set("reference.fa.gz.fai", invalidText))).rejects.toThrow(/UTF-8 FASTA index/);
  for (const [key, suffix, bad] of [
    ["index", ".fai", fixture("example.fa.fai")],
    ["fasta", "", damaged],
    ["gzi", ".gzi", damaged],
  ] as const) {
    await expect(pack({ ...project, reference: { ...reference, [key]: bad } })).rejects.toThrow(/assembly|BGZF|bgzip/);
    const copy = new Map(files);
    copy.set("reference.fa.gz" + suffix, bad);
    await expect(reopen(copy)).rejects.toThrow(/assembly|BGZF|bgzip/);
  }
  delete reference.gzi;
  await expect(pack(project)).rejects.toThrow(/gzi/);
  const plain = await withDna();
  plain.genome.chromosomes[0].length++;
  await expect(pack(plain)).rejects.toThrow(/match this assembly/);
  plain.reference.index = new File([], "empty");
  await expect(pack(plain)).rejects.toThrow(/Include the FASTA/);
});

it("checks combined payload, track count and each index limit before reading the FASTA", async () => {
  const project = await withDna();
  const { reference } = project;
  const slice = vi.spyOn(reference.fasta, "slice");
  const oversized = { size: MAX_INDEX_BYTES + 1 } as File;
  for (const key of ["index", "gzi"]) {
    await expect(pack({ ...project, reference: { ...reference, [key]: oversized } })).rejects.toThrow(/32 MiB/);
  }
  await expect(pack({ ...project, tracks: Array(101).fill(project.tracks[0]) })).rejects.toThrow(/100 searchable/);
  Object.defineProperty(reference.fasta, "size", { value: MAX_PROJECT_BYTES - reference.index.size });
  await expect(pack(project)).rejects.toThrow(/256 MiB/);
  expect(slice).not.toHaveBeenCalled();
});
