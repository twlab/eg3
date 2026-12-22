import { DataHubParser } from "wuepgg3-track";
import type { CollectionRow } from "@/lib/collectionRows";
import type { Project } from "@/lib/collections";

function toTrack(row: CollectionRow) {
  const { accession, sample, assay, target, output, lab, experiment, replicate, dataset, url, type } = row;
  const specimen = sample.replace(/^(Homo sapiens|Mus musculus|Drosophila melanogaster|Caenorhabditis elegans) /, "");
  const shortSample = specimen.length > 24 ? specimen.slice(0, 23) + "…" : specimen;
  const label = [target || (dataset ? output : assay), shortSample].filter(Boolean).join(" · ");
  const metadata = {
    Accession: accession, Sample: sample, Assay: assay, Target: target, Output: output,
    Lab: lab, Experiment: experiment, Replicate: replicate, Dataset: dataset,
  };
  return {
    name: (label ? label + " · " : "") + accession, type, url,
    options: type === "bed" ? { unindexedBed: true } : {},
    metadata: Object.fromEntries(Object.entries(metadata).filter(([, value]) => value)),
  };
}

export function collectionTracks(rows: CollectionRow[], project: Project, genome: string) {
  return new DataHubParser().getTracksInHub(rows.map(toTrack), project, genome);
}

export function fileRecord(project: Project, accession: string) {
  const base = project === "ENCODE" ? "https://www.encodeproject.org/files/" : "https://data.4dnucleome.org/files-processed/";
  return base + accession + "/";
}
