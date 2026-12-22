import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { searchSources } from "wuepgg3-track/src/geneSearch/sources";
import { openProject, packProject } from "../src/lib/genomeProject/project";
import type { Response } from "../src/lib/genomeProject/project.worker";
import { openGenomeProject } from "./project";

const terminate = vi.fn();
vi.mock("../src/lib/genomeProject/project.worker?worker&inline", () => ({
  default: class {
    terminate = terminate;
    onmessage!: (event: { data: Response }) => void;
    postMessage({ file }: { file: File }) {
      openProject(file, status => this.onmessage({ data: { status } })).then(
        project => this.onmessage({ data: { project } }),
        error => this.onmessage({ data: { error: error.message } }),
      );
    }
  },
}));

const example = new File([
  readFileSync(new URL("../../docs/docs/use-the-browser/img/example.eg3.zip", import.meta.url)),
], "example.eg3.zip");

beforeEach(() => { terminate.mockClear(); });

it("returns searchable local tracks and never connects a ZIP's external FASTA", async () => {
  const project = await openProject(example, () => {});
  project.genome.publicFasta = { url: "https://example.org/reference.fa" };
  const file = new File([await packProject(project, () => {})], "linked.eg3.zip");
  const options = await openGenomeProject(file);
  expect(options.customGenome).not.toHaveProperty("publicFasta");
  expect(options.reference).toBeUndefined();
  expect(options.viewRegion).toBe(project.region);
  expect(options.tracks![0].type).toBe("ruler");
  const sources = searchSources(options.tracks!.map(({ type, files, fileObj, label, metadata }) =>
    ({ type, files, fileObj, label, metadata })), project.genome.id);
  expect(sources.map(s => s.label)).toEqual(["Curated genes", "Second release"]);
  expect(sources.every(s => !!s.local)).toBe(true);
  expect(terminate).toHaveBeenCalledOnce();
});

it("rejects invalid files and terminates on failure or cancellation", async () => {
  await expect(openGenomeProject(new File([], "broken.zip"))).rejects.toThrow(/damaged/);
  expect(terminate).toHaveBeenCalledOnce();
  const controller = new AbortController();
  const pending = openGenomeProject(example, { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  expect(terminate).toHaveBeenCalledTimes(2);
  await expect(openGenomeProject(example, { signal: controller.signal })).rejects.toBe(controller.signal.reason);
  expect(terminate).toHaveBeenCalledTimes(2);
});
