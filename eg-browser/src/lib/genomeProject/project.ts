import { parseAssemblyText, type FaiEntry } from "@/components/genome-hub/assemblyBuilder";
import { fileBytes, MAX_INDEX_BYTES, type LocalFastaFiles } from "../fastaBytes";
import { buildFastaIndex } from "../buildFastaIndex";
import { openBgzf } from "../bgzfFasta";
import { createIndexedFasta } from "../localFasta";
import { checkEntries, readArchive, writeArchive } from "./archive";
import { display, interval, portableGenome, record, type Project, type ProjectTrack } from "./model";
import { MAX_PROJECT_TRACKS } from "./limits";
import { validateGene } from "./validateGene";

const plain = "reference.fa";
const bgzf = "reference.fa.gz";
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

function member(files: Map<string, File>, name: string) {
  const part = files.get(name);
  if (!part) throw new Error("Missing " + name + " in the project ZIP.");
  return part;
}

function checkTrackFiles(track: ProjectTrack) {
  if (track.files.length !== 3 || suffixes.some((_, i) => !track.files[i]?.size)) {
    throw new Error("Include the refBed data and both indexes for " + track.label + ".");
  }
}

function checkReferenceFiles({ fasta, index, gzi }: LocalFastaFiles) {
  if (!fasta?.size || !index?.size || (gzi !== undefined && !gzi?.size)) {
    throw new Error("Include the FASTA, its .fai and, for BGZF, its .gzi index.");
  }
  if (index.size > MAX_INDEX_BYTES || (gzi && gzi.size > MAX_INDEX_BYTES)) {
    throw new Error("Each bundled FASTA index must be at most 32 MiB.");
  }
}

// The indexed reader samples large assemblies and checks more headers on demand.
// Plain FASTA is bounded by the ZIP budget, so also scan its full layout in chunks.
// Compare parsed rows to allow reordered indexes, comments and alternate line endings.
async function checkLayout(fasta: File, text: string) {
  const actual = await buildFastaIndex(fasta);
  if (actual === text) return;
  const supplied = new Map<string, FaiEntry>();
  parseAssemblyText(text, row => supplied.set(row.name, row));
  parseAssemblyText(actual, row => {
    const match = supplied.get(row.name);
    const single = row.length === row.bases && row.offset + row.length === fasta.size;
    if (!match || row.length !== match.length || row.offset !== match.offset || row.bases !== match.bases ||
        (row.width !== match.width && !(single && match.width === row.bases))) {
      throw new Error("The bundled FASTA and .fai disagree at " + row.name + ".");
    }
    supplied.delete(row.name);
  });
  if (supplied.size) throw new Error("The bundled FASTA and .fai have different sequences.");
}

type Progress = (status: string) => void;
export async function checkProject(project: Project, progress: Progress) {
  if (!interval(project.region, project.genome.chromosomes)) throw new Error("The opening region is outside this assembly.");
  if (project.reference) {
    if (project.genome.publicFasta) throw new Error("A project can include only one FASTA source. Choose the public link or the local files.");
    progress("Checking bundled FASTA…");
    const { fasta, index, gzi } = project.reference;
    const source = fileBytes(fasta);
    const data = gzi ? await openBgzf(source, new Uint8Array(await gzi.arrayBuffer())) : source;
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await index.arrayBuffer());
    } catch {
      throw new Error("Could not read the bundled .fai. Choose a UTF-8 FASTA index.");
    }
    await createIndexedFasta(data, text, project.genome.chromosomes);
    if (!gzi) await checkLayout(fasta, text);
  }
  for (const [i, track] of project.tracks.entries()) {
    progress("Checking gene track " + (i + 1) + " of " + project.tracks.length + "…");
    try {
      await validateGene(track.files, project.genome.chromosomes);
    } catch (e) {
      throw new Error(track.label + " — " + (e instanceof Error ? e.message : "Check the data and both indexes."));
    }
  }
}

// The portable project and the hosted catalog use the same checked files
// with predictable names. Neither format includes paths from the device.
export function projectResources(project: Project) {
  if (project.tracks.length > MAX_PROJECT_TRACKS) throw new Error("Choose up to 100 searchable gene tracks.");
  const files = new Map<string, File>();
  const genes = project.tracks.map((track, i) => {
    checkTrackFiles(track);
    const filename = baseName(i);
    suffixes.forEach((suffix, n) => files.set(filename + suffix, track.files[n]));
    return { filename, ...display(track) };
  });
  const reference = project.reference;
  const name = reference?.gzi ? bgzf : plain;
  if (reference) {
    checkReferenceFiles(reference);
    files.set(name, reference.fasta);
    files.set(name + ".fai", reference.index);
    if (reference.gzi) files.set(name + ".gzi", reference.gzi);
  }
  return { files, genes, reference: reference ? name : undefined };
}

export async function packProject(project: Project, progress: Progress) {
  const genome = portableGenome(project.genome);
  if (!project.tracks.length) throw new Error("Choose between 1 and 100 searchable gene tracks.");
  const { files, genes, reference } = projectResources(project);
  // Keep both the ordinary genome definition and the local data hub usable
  // after extraction. The project descriptor stores the current view separately.
  const hub = genes.map(gene => ({ type: "refbed", ...gene, showOnHubLoad: true }));
  const version = reference ? { version: 2, reference } : { version: 1 };
  files.set("project.json", jsonPart("project.json", { format, ...version, region: project.region }));
  files.set("genome.json", jsonPart("genome.json", genome));
  files.set("hub.config.json", jsonPart("hub.config.json", hub));
  checkEntries(files);
  await checkProject({ ...project, genome }, progress);
  progress("Packing project…");
  return writeArchive(files);
}

export async function openProject(file: File, progress: Progress): Promise<Project> {
  const files = await readArchive(file);
  const info = await readJson(files, "project.json");
  if (!record(info) || info.format !== format || (info.version !== 1 && info.version !== 2)) {
    throw new Error("This browser supports EG3 genome project versions 1 and 2.");
  }
  let reference: LocalFastaFiles | undefined;
  if (info.version === 2) {
    const name = info.reference;
    if (name !== plain && name !== bgzf) throw new Error("Expected reference.fa or reference.fa.gz in project.json.");
    reference = { fasta: member(files, name), index: member(files, name + ".fai") };
    if (name === bgzf) reference.gzi = member(files, name + ".gzi");
    checkReferenceFiles(reference);
  } else if (info.reference !== undefined) {
    throw new Error("Version 1 projects cannot include a bundled FASTA.");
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
    const track = { ...display(entry), files: suffixes.map(suffix => member(files, base + suffix)) };
    checkTrackFiles(track);
    return track;
  });
  const referenceCount = reference ? (reference.gzi ? 3 : 2) : 0;
  if (files.size !== 3 + 3 * tracks.length + referenceCount) throw new Error("Unexpected files in the project ZIP.");
  const project: Project = { genome, region, tracks };
  if (reference) project.reference = reference;
  await checkProject(project, progress);
  return project;
}
