import { readArchive, writeArchive } from "./archive";
import { display, interval, portableGenome, record, type Project, type ProjectTrack } from "./model";
import { MAX_PROJECT_TRACKS } from "./limits";
import { validateGene } from "./validateGene";

const format = "eg3-genome-project";
const MAX_JSON = 32 * 1024 * 1024;
const baseName = (index: number) => "track-" + String(index + 1).padStart(3, "0") + ".refbed.gz";
const suffixes = ["", ".tbi", ".names.tsv.gz"];

function jsonPart(name: string, value: unknown) {
  const file = new File([JSON.stringify(value) + "\n"], name, { type: "application/json" });
  if (file.size > MAX_JSON) throw new Error(name + " exceeds the 32 MiB limit.");
  return file;
}

async function readJson(files: Map<string, File>, name: string): Promise<unknown> {
  const file = files.get(name);
  if (!file) {
    if (name === "project.json") throw new Error("Choose a genome project ZIP from Tracks → Save Genome Project. To open a single gene track ZIP, extract its three files and use Local Tracks → refBed.");
    throw new Error("Missing " + name + " in the project ZIP.");
  }
  if (file.size > MAX_JSON) throw new Error(name + " exceeds the 32 MiB limit.");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
  } catch {
    throw new Error("Could not read " + name + " in the project ZIP.");
  }
}

type Progress = (status: string) => void;
async function check(project: Project, progress: Progress) {
  if (!interval(project.region, project.genome.chromosomes)) throw new Error("The opening region is outside this assembly.");
  if (!project.tracks.length || project.tracks.length > MAX_PROJECT_TRACKS) throw new Error("Choose between 1 and 100 searchable gene tracks.");
  for (const [i, track] of project.tracks.entries()) {
    progress("Checking gene track " + (i + 1) + " of " + project.tracks.length + "…");
    if (track.files.length !== 3 || track.files.some(f => !f.size)) {
      throw new Error("Include the refBed data and both indexes for " + track.label + ".");
    }
    try {
      await validateGene(track.files, project.genome.chromosomes);
    } catch (e) {
      throw new Error(track.label + " — " + (e instanceof Error ? e.message : "Check the data and both indexes."));
    }
  }
}

export async function packProject(project: Project, progress: Progress) {
  const genome = portableGenome(project.genome);
  await check({ ...project, genome }, progress);
  const files = new Map<string, File>();
  const hub = project.tracks.map((track, i) => {
    const filename = baseName(i);
    suffixes.forEach((suffix, n) => files.set(filename + suffix, track.files[n]));
    return { type: "refbed", filename, ...display(track), showOnHubLoad: true };
  });
  // Keep both the ordinary genome definition and the local data hub usable
  // after extraction. The project descriptor stores the current view separately.
  files.set("project.json", jsonPart("project.json", { format, version: 1, region: project.region }));
  files.set("genome.json", jsonPart("genome.json", genome));
  files.set("hub.config.json", jsonPart("hub.config.json", hub));
  progress("Packing project…");
  return writeArchive(files);
}

export async function openProject(file: File, progress: Progress): Promise<Project> {
  const files = await readArchive(file);
  const info = await readJson(files, "project.json");
  if (!record(info) || info.format !== format || info.version !== 1) {
    throw new Error("This browser supports EG3 genome project version 1.");
  }
  const genome = portableGenome(await readJson(files, "genome.json"));
  const region = interval(info.region, genome.chromosomes);
  if (!region) throw new Error("The opening region is outside this assembly.");
  const hub = await readJson(files, "hub.config.json");
  if (!Array.isArray(hub) || !hub.length || hub.length > MAX_PROJECT_TRACKS) throw new Error("Expected 1–100 gene tracks in hub.config.json.");
  const tracks: ProjectTrack[] = hub.map((entry: unknown, i) => {
    const base = baseName(i);
    if (!record(entry) || entry.type !== "refbed" || entry.filename !== base) {
      throw new Error("Expected a local refBed file named " + base + " for track " + (i + 1) + ".");
    }
    return { ...display(entry), files: suffixes.map(suffix => {
      const part = files.get(base + suffix);
      if (!part) throw new Error("Missing " + base + suffix + " in the project ZIP.");
      return part;
    }) };
  });
  if (files.size !== 3 + 3 * tracks.length) throw new Error("Unexpected files in the project ZIP.");
  const project = { genome, region, tracks };
  await check(project, progress);
  return project;
}
