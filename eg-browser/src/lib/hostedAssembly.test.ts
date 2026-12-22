import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { readArchive } from "./genomeProject/archive";
import { packGenomeHub } from "./genomeProject/hosted";
import { openProject } from "./genomeProject/project";
import { normalizeAssemblyUrl, readHostedAssembly } from "./hostedAssembly";

const folder = "https://lab.example.org/v1/";
const url = folder + "demo.json";

afterEach(() => { vi.unstubAllGlobals(); });

function serve(data: unknown) {
  const request = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal("fetch", request);
  return request;
}

function definition() {
  const ruler = { type: "ruler", name: "Ruler" };
  const name = "track-001.refbed.gz";
  const track = {
    type: "refbed", name, label: "Genes", flip: false, url: folder + name,
    indexUrl: folder + name + ".tbi", options: { searchIndex: folder + name + ".names.tsv.gz" },
  };
  return {
    id: "demo", name: "demo", chromosomes: [{ name: "seq1", length: 100 }], defaultRegion: "seq1:1-100",
    defaultTracks: [ruler, track], annotationTracks: { Ruler: [ruler], Genes: [track] },
  };
}

it("opens the actual GenomeHub export, including search and DNA, with a single anonymous request", async () => {
  const demo = new URL("../../../docs/docs/use-the-browser/img/demo-genes.eg3.zip", import.meta.url);
  const project = await openProject(new File([readFileSync(demo)], "demo.zip"), () => {});
  project.tracks[0].options = { height: 40, color: "#2255ee" };
  project.tracks[0].flip = true;
  const zip = await packGenomeHub(project, { folder, label: "Lab", species: "Demo" }, () => {});
  const files = await readArchive(new File([zip], "hub.zip"));
  const definition = JSON.parse(await files.get(project.genome.id + ".json")!.text());
  const request = serve(definition);
  const genome = await readHostedAssembly(url, new AbortController().signal);
  expect(genome).toEqual(definition);
  expect(genome.annotationTracks.Genes[0].options.searchIndex).toBe(folder + "track-001.refbed.gz.names.tsv.gz");
  expect(genome.publicFasta).toEqual({ url: folder + "reference.fa", fai: folder + "reference.fa.fai" });
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(url, expect.objectContaining({
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: expect.any(AbortSignal),
  }));
});

it("accepts exports with no genes and a public S3 reference", async () => {
  const { annotationTracks, ...genome } = definition();
  const empty = { ...genome, defaultTracks: annotationTracks.Ruler, annotationTracks: { ...annotationTracks, Genes: [] },
    publicFasta: { url: "s3://public-lab/dna.fa.gz", gzi: "s3://public-lab/dna.fa.gz.gzi" } };
  serve(empty);
  await expect(readHostedAssembly(url, new AbortController().signal)).resolves.toEqual(empty);
});

it("normalizes public links and rejects private or unsupported locations before any request", async () => {
  expect(normalizeAssemblyUrl(" HTTPS://LAB.EXAMPLE.ORG:443/v1/demo.json ")).toBe(url);
  const request = serve(definition());
  for (const bad of [
    "./demo.json", "http://lab.example.org/demo.json", "s3://lab/demo.json", "file:///demo.json",
    "https://user:secret@lab.example.org/demo.json", "https://@lab.example.org/demo.json",
    "https://localhost/demo.json", "https://host.internal/demo.json", "https://192.168.1.1/demo.json",
    "https://[::1]/demo.json", "https://0x7f000001/demo.json", url + "?token=secret", url + "#secret",
    url + "?", url + "#", url + ".zip", folder,
  ]) {
    await expect(readHostedAssembly(bad, new AbortController().signal)).rejects.toThrow(/^Use a public HTTPS .*fragment\.$/);
  }
  await expect(readHostedAssembly(folder + "index.json", new AbortController().signal)).rejects.toThrow(/beside index.json/);
  expect(request).not.toHaveBeenCalled();
});

it("rejects catalog indexes, invalid coordinates, unsafe resources and unrecognized track settings", async () => {
  const { annotationTracks, ...genome } = definition();
  const badUrl = "https://lab.example.org/file?token=secret";
  const full = { ...genome, annotationTracks };
  for (const input of [
    { schemaVersion: 2, hubs: [] }, { ...full, defaultRegion: "seq1:1-101" },
    { ...full, chromosomes: [...genome.chromosomes, ...genome.chromosomes] },
    { ...full, id: "constructor", name: "constructor" },
    { ...full, publicFasta: { url: folder + "dna.fa", fai: badUrl } },
    { ...full, twoBitURL: badUrl }, { ...full, snpSearch: { species: "human" } },
    { ...full, annotationTracks: { ...annotationTracks, Genes: [{ ...annotationTracks.Genes[0], url: badUrl }] } },
    ...[
      { url: badUrl }, { indexUrl: "https://lab.local/genes.tbi" },
      { options: { searchIndex: "javascript:secret" } },
      { options: { ...annotationTracks.Genes[0].options, script: "secret" } },
      { type: "geneAnnotation" },
    ].map(change => {
      const gene = { ...annotationTracks.Genes[0], ...change };
      return { ...genome, defaultTracks: [...annotationTracks.Ruler, gene], annotationTracks: { ...annotationTracks, Genes: [gene] } };
    }),
  ]) {
    const request = serve(input);
    await expect(readHostedAssembly(url, new AbortController().signal)).rejects.toThrow(/^Use the assembly JSON .*URLs\.$/);
    expect(request).toHaveBeenCalledOnce();
  }
});

it("masks request and parsing errors and retains the decoded JSON size limit", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValueOnce(new Response("secret"))
    .mockResolvedValueOnce(new Response(" ".repeat(8 * 1024 * 1024) + JSON.stringify(definition()))));
  for (let i = 0; i < 3; i++) {
    await expect(readHostedAssembly(url, new AbortController().signal)).rejects.toThrow(/^Could not read .*8 MiB\.$/);
  }
});

it("does not start or finish an abandoned preview", async () => {
  const request = serve(definition());
  const controller = new AbortController();
  const pending = readHostedAssembly(url, controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  await expect(readHostedAssembly(url, controller.signal)).rejects.toBe(controller.signal.reason);
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
});
