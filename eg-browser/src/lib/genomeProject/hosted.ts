import { checkEntries, writeArchive } from "./archive";
import { hubFolder, hubProblem, type HubOptions } from "./hubOptions";
import { portableGenome, type Project } from "./model";
import { checkProject, projectResources } from "./project";

// Match readGenomeJson's decoded limit. Keep the JSON compact so assemblies
// with many contigs can still be served unchanged by a static web host.
function catalogFile(name: string, data: unknown) {
  const file = new File([JSON.stringify(data) + "\n"], name, { type: "application/json" });
  if (file.size > 8 * 1024 * 1024) throw new Error(name + " exceeds the 8 MiB GenomeHub limit.");
  return file;
}

export async function packGenomeHub(project: Project, options: HubOptions, progress: (status: string) => void) {
  const id = project.genome.id;
  const problem = hubProblem(id, options);
  if (problem) throw new Error(problem);
  const folder = hubFolder(options.folder);
  const genome = portableGenome({ ...project.genome, name: id, defaultRegion: project.region });
  const { files, genes, reference } = projectResources(project);
  const tracks = genes.map(({ filename, label, flip, options }) => {
    const url = folder + filename;
    return {
      type: "refbed", name: filename, label, flip, url, indexUrl: url + ".tbi",
      options: { ...options, searchIndex: url + ".names.tsv.gz" },
    };
  });
  const index = {
    schemaVersion: 2, defaultHubId: "default",
    hubs: [{ id: "default", label: options.label.trim(),
      species: [{ name: options.species.trim(), assemblies: [id] }] }],
  };
  const definition = {
    ...genome,
    defaultTracks: [...(genome.defaultTracks ?? []), ...tracks],
    annotationTracks: { ...genome.annotationTracks, Genes: tracks },
    ...(reference && { publicFasta: {
      url: folder + reference, fai: folder + reference + ".fai",
      ...(project.reference?.gzi && { gzi: folder + reference + ".gzi" }),
    } }),
  };
  files.set("index.json", catalogFile("index.json", index));
  files.set(id + ".json", catalogFile(id + ".json", definition));
  checkEntries(files);
  await checkProject({ ...project, genome }, progress);
  progress("Packing GenomeHub…");
  return writeArchive(files);
}
