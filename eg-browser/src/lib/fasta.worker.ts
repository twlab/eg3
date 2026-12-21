import { parseAssemblyText } from "../components/genome-hub/assemblyBuilder";
import { buildFastaIndex } from "./buildFastaIndex";
import { openBgzf } from "./bgzfFasta";
import { fileBytes, MAX_HEADER, MAX_INDEX_BYTES, type Chromosomes, type Locus, type ReferenceInput, type RemoteReference } from "./fastaBytes";
import { createIndexedFasta } from "./localFasta";
import { fetchFastaIndex, openRemoteBytes, resolveFastaUrls } from "./remoteFasta";

export type AssemblyInput = File | string | RemoteReference;
export type ParsedAssembly = ReturnType<typeof parseAssemblyText> & { indexText?: string; generatedIndex?: File };
export type Request =
  | { type: "parse"; input: AssemblyInput; detectFasta: boolean }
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

// Inspect only single local selections. Never scan a remote or compressed
// reference, or a FASTA supplied alongside its existing index.
async function isFasta(file: File) {
  if (/\.gzi$/i.test(file.name)) throw new Error("Select a BGZF FASTA, its .fai and its .gzi together.");
  const prefix = new Uint8Array(await file.slice(0, MAX_HEADER).arrayBuffer());
  const first = prefix.find(byte => byte !== 10 && byte !== 13);
  return first === 62 || (prefix[0] === 31 && prefix[1] === 139) || /\.(?:fa|fasta|fna|fas)$/i.test(file.name);
}

async function generate(file: File, id: number) {
  let last = -Infinity;
  const progress = (bytes: number) => {
    const now = performance.now();
    if (now - last < 100 && bytes !== file.size) return;
    last = now;
    self.postMessage({ id, progress: { bytes, total: file.size } });
  };
  progress(0);
  const text = await buildFastaIndex(file, progress);
  const generatedIndex = new File([text], file.name + ".fai", { type: "text/plain" });
  return { text, generatedIndex };
}

async function open(input: ReferenceInput, chromosomes: Chromosomes, indexText?: string) {
  const remote = "url" in input;
  const indexFile = remote ? input : input.index;
  const index = indexText ?? (indexFile ? await readIndex(indexFile) : undefined);
  if (index === undefined) throw new Error("Missing FASTA index.");
  const files = remote ? resolveFastaUrls(input.url, input.fai, input.gzi) : input;
  const raw = "url" in files ? await openRemoteBytes(files.url) : fileBytes(files.fasta);
  const source = files.gzi ? await openBgzf(raw, await indexBytes(files.gzi)) : raw;
  return createIndexedFasta(source, index, chromosomes);
}

let reader: Awaited<ReturnType<typeof createIndexedFasta>> | undefined;
async function run(job: Request, id: number) {
  switch (job.type) {
    case "parse": {
      if (job.detectFasta && job.input instanceof File && await isFasta(job.input)) {
        const { text, generatedIndex } = await generate(job.input, id);
        return { ...parseAssemblyText(text), generatedIndex };
      }
      const text = await readIndex(job.input);
      const parsed = parseAssemblyText(text);
      if (typeof job.input === "object" && "url" in job.input && parsed.format !== "fai") {
        throw new Error("Use the five-column .fai index for this FASTA.");
      }
      return { ...parsed, indexText: parsed.format === "fai" ? text : undefined };
    }
    case "open": {
      const local = "fasta" in job.input ? job.input : undefined;
      if (local && !local.index && local.gzi) throw new Error("Select the BGZF FASTA, its .fai and its .gzi together.");
      const built = local && !local.index ? await generate(local.fasta, id) : undefined;
      reader = await open(job.input, job.chromosomes, built?.text ?? job.indexText);
      return built?.generatedIndex;
    }
    case "read":
      if (!reader) throw new Error("Reconnect the reference to read bases.");
      return reader.getData(job.loci);
  }
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: Request }>) => {
  try {
    const result = await run(data.job, data.id);
    self.postMessage({ id: data.id, result });
  } catch (error) {
    const message = error instanceof Error && !(error instanceof DOMException)
      ? error.message : "Could not read this reference. Reconnect the FASTA and its indexes.";
    self.postMessage({ id: data.id, error: message });
  }
};
