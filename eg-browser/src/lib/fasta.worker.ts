import { parseAssemblyText } from "../components/genome-hub/assemblyBuilder";
import { openBgzf } from "./bgzfFasta";
import { fileBytes, MAX_INDEX_BYTES, type Chromosomes, type Locus, type ReferenceInput, type RemoteReference } from "./fastaBytes";
import { createIndexedFasta } from "./localFasta";
import { fetchFastaIndex, openRemoteBytes, resolveFastaUrls } from "./remoteFasta";

export type AssemblyInput = File | string | RemoteReference;
export type ParsedAssembly = ReturnType<typeof parseAssemblyText> & { indexText?: string };
export type Request =
  | { type: "parse"; input: AssemblyInput }
  | { type: "open"; input: ReferenceInput; chromosomes: Chromosomes; indexText?: string }
  | { type: "read"; loci: Locus[] };

async function indexBytes(file: File | string) {
  if (typeof file === "string") return fetchFastaIndex(file);
  if (file.size > MAX_INDEX_BYTES) throw new Error("Choose an index or sizes file up to 32 MiB.");
  return new Uint8Array(await file.arrayBuffer());
}

async function readIndex(input: AssemblyInput) {
  if (typeof input === "string") return input;
  const file = input instanceof File ? input : resolveFastaUrls(input.url, input.fai, input.gzi).fai;
  return new TextDecoder().decode(await indexBytes(file));
}

async function open(input: ReferenceInput, chromosomes: Chromosomes, indexText?: string) {
  const remote = "url" in input;
  const index = indexText ?? await readIndex(remote ? input : input.index);
  const files = remote ? resolveFastaUrls(input.url, input.fai, input.gzi) : input;
  const raw = "url" in files ? await openRemoteBytes(files.url) : fileBytes(files.fasta);
  const source = files.gzi ? await openBgzf(raw, await indexBytes(files.gzi)) : raw;
  return createIndexedFasta(source, index, chromosomes);
}

let reader: Awaited<ReturnType<typeof createIndexedFasta>> | undefined;
async function run(job: Request) {
  switch (job.type) {
    case "parse": {
      const text = await readIndex(job.input);
      const parsed = parseAssemblyText(text);
      if (typeof job.input === "object" && "url" in job.input && parsed.format !== "fai") {
        throw new Error("Use the five-column .fai index for this FASTA.");
      }
      return { ...parsed, indexText: parsed.format === "fai" ? text : undefined };
    }
    case "open":
      reader = await open(job.input, job.chromosomes, job.indexText);
      return;
    case "read":
      if (!reader) throw new Error("Reconnect the reference to read bases.");
      return reader.getData(job.loci);
  }
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: Request }>) => {
  try {
    const result = await run(data.job);
    self.postMessage({ id: data.id, result });
  } catch (error) {
    const message = error instanceof Error && !(error instanceof DOMException)
      ? error.message : "Could not read this reference. Reconnect the FASTA and its indexes.";
    self.postMessage({ id: data.id, error: message });
  }
};
