import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parseGenomeIndex } from "wuepgg3-track/src/genome-hub/catalog";
import { validateGenomeData } from "wuepgg3-track/src/genome-hub/genome-schema";
import { parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";
import { geneSearchTabs, preferredGeneIndex } from "wuepgg3-track/src/geneSearch/sources";
import { parseAssemblyText } from "@/components/genome-hub/assemblyBuilder";
import { readArchive } from "./archive";
import { packGenomeHub } from "./hosted";
import { hubFolder, hubProblem } from "./hubOptions";
import type { Project } from "./model";
import { openProject } from "./project";

const folder = "https://data.example.org/assemblies/v1/";
const options = { folder, label: "Lab genomes", species: "Example species" };
const progress = () => {};

function demo() {
  const url = new URL("../../../../docs/docs/use-the-browser/img/demo-genes.eg3.zip", import.meta.url);
  return openProject(new File([readFileSync(url)], "demo.zip"), progress);
}

async function unpack(project: Project) {
  const archive = await packGenomeHub(project, options, progress);
  const files = await readArchive(new File([archive], "hub.zip"));
  const index = JSON.parse(await files.get("index.json")!.text());
  const genome = JSON.parse(await files.get(project.genome.id + ".json")!.text());
  expect(validateGenomeData(genome).valid).toBe(true);
  const config = parseSiteGenome(genome, project.genome.id);
  expect(config.publicFasta).toEqual(genome.publicFasta);
  return { files, index, genome, config };
}

it("produces a catalog that opens the chosen region, lists the selected tracks and loads one search tab per release", async () => {
  const { genome, tracks: [gene] } = await demo();
  const secret = "https://unrelated.example.org/?token=private";
  const first = { ...gene, flip: true, options: { color: "#123456", height: 30, searchIndex: secret } };
  const second = { ...gene, files: gene.files.map(f => new File([f], "private-" + f.name)) };
  const cytobands = { ctgB: [{ chrom: "ctgB", name: "q1", chromStart: 0, chromEnd: 80, gieStain: "gneg" }] };
  const project = {
    genome: { ...genome, name: "Private assembly", cytobands, twoBitURL: secret, publicHubList: [secret], defaultTracks: [{ url: secret }] },
    region: "ctgB:3-25", tracks: [first, second],
  };
  const { index, files, config, genome: output } = await unpack(project);
  const catalog = parseGenomeIndex(index);
  expect(catalog.labels[catalog.defaultHubId]).toBe(options.label);
  expect(catalog.collections[catalog.defaultHubId]).toMatchObject([{ name: options.species, assemblies: [genome.id] }]);
  expect(output).toMatchObject({ name: genome.id, id: genome.id, defaultRegion: project.region, cytobands });
  expect(JSON.stringify(output)).not.toMatch(/private|unrelated/i);
  expect(output.publicFasta).toBeUndefined();
  expect(output.annotationTracks.Genes).toEqual(output.defaultTracks.slice(1));
  expect(config.defaultTracks.map(t => t.type)).toEqual(["ruler", "refbed", "refbed"]);
  expect(config.defaultTracks[1]).toMatchObject({ flip: true, options: { color: "#123456", height: 30 } });
  const tabs = geneSearchTabs(config.annotationTracks, output.defaultTracks, genome.id);
  expect(tabs.map(tab => tab.label)).toEqual([gene.label, gene.label + " (2)"]);
  expect(preferredGeneIndex(config.annotationTracks, genome.id)).toBe(tabs[0].source!.namesUrl);
  expect(files.size).toBe(8);
  for (const [i, tab] of tabs.entries()) {
    const { url, indexUrl, namesUrl } = tab.source!;
    expect(url).toBe(folder + "track-00" + (i + 1) + ".refbed.gz");
    expect(indexUrl).toBe(url + ".tbi");
    expect(namesUrl).toBe(url + ".names.tsv.gz");
    for (const [j, address] of [url, indexUrl, namesUrl].entries()) {
      expect(await files.get(address.slice(folder.length))!.arrayBuffer()).toEqual(await gene.files[j].arrayBuffer());
    }
  }
});

it("can publish the assembly alone with an explicitly chosen public FASTA and no downloads", async () => {
  const { genome, region } = await demo();
  const publicFasta = { url: "https://dna.example.org/data.fa", fai: "https://dna.example.org/index" };
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No network"));
  try {
    const { files, genome: output } = await unpack({ genome: { ...genome, publicFasta }, region, tracks: [] });
    expect([...files.keys()]).toEqual(["index.json", genome.id + ".json"]);
    expect(output.defaultTracks).toEqual([{ type: "ruler", name: "Ruler" }]);
    expect(output.publicFasta).toEqual(publicFasta);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it.each([false, true])("links the packaged reference to its matching indexes (BGZF %s)", async compressed => {
  const project = await demo();
  if (compressed) {
    const fixture = (suffix: string) => new File([readFileSync(new URL(
      "../../../../docs/static/downloads/local/example-bgzf.fa.gz" + suffix, import.meta.url,
    ))], "private.fa.gz" + suffix);
    project.reference = { fasta: fixture(""), index: fixture(".fai"), gzi: fixture(".gzi") };
    project.genome.chromosomes = parseAssemblyText(await project.reference.index.text()).chromosomes;
  }
  const { files, genome } = await unpack(project);
  const base = compressed ? "reference.fa.gz" : "reference.fa";
  const url = folder + base;
  expect(genome.publicFasta).toEqual({ url, fai: url + ".fai", ...(compressed && { gzi: url + ".gzi" }) });
  for (const [file, suffix] of [[project.reference!.fasta, ""], [project.reference!.index, ".fai"],
    [project.reference!.gzi, ".gzi"]] as const) {
    expect(await files.get(base + suffix)?.arrayBuffer()).toEqual(await file?.arrayBuffer());
  }
});

it("checks project files and the GenomeHub JSON limit before returning an archive", async () => {
  const project = await demo();
  const pack = () => packGenomeHub(project, options, progress);
  project.genome.publicFasta = { url: folder + "dna.fa?token=secret" };
  await expect(pack()).rejects.toThrow(/public HTTPS/);
  project.genome.publicFasta = { url: folder + "dna.fa" };
  await expect(pack()).rejects.toThrow(/one FASTA source/);
  delete project.genome.publicFasta;
  project.tracks[0].files[1] = new File(["invalid"], "invalid.tbi");
  await expect(pack()).rejects.toThrow(/Tabix/);
  project.tracks = [];
  project.genome.chromosomes.push({ name: "x".repeat(8 * 1024 * 1024), length: 1 });
  await expect(pack()).rejects.toThrow(/8 MiB/);
});

it("requires a public HTTPS directory and hides invalid or sensitive addresses from errors", () => {
  expect(hubFolder("  https://DATA.example.org/assemblies/v1 ")).toBe(folder);
  expect(hubFolder("https://bucket.s3.us-east-1.amazonaws.com")).toBe("https://bucket.s3.us-east-1.amazonaws.com/");
  for (const value of ["", "s3://bucket/prefix", "https://127.0.0.1", "https://localhost/test",
    "https://secret@example.org/", "https://example.org/test with spaces", "http://example.org/",
    folder + "index.json", folder + "?token=secret", folder + "#secret"]) {
    expect(() => hubFolder(value)).toThrow();
    const problem = hubProblem("lab", { ...options, folder: value });
    expect(problem).toMatch(/folder/);
    expect(problem).not.toContain("secret");
  }
});

it("rejects unsupported picker labels, built-in IDs and names that conflict on disk", () => {
  expect(hubProblem("lab-v2.1", options)).toBe("");
  for (const id of ["", "Index", "__proto__", "a/b", "con", "aux.1", "hg38", "MM39", "PAN010Mat"]) {
    expect(hubProblem(id, options)).toMatch(/assembly ID/);
  }
  for (const value of [" ", "a\nb", "x".repeat(241)]) {
    expect(hubProblem("lab", { ...options, label: value })).toMatch(/hub label/);
    expect(hubProblem("lab", { ...options, species: value })).toMatch(/species name/);
  }
});
