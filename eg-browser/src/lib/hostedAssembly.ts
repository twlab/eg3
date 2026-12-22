import isEqual from "lodash/isEqual";
import type { IGenome } from "wuepgg3-track";
import { readGenomeJson } from "wuepgg3-track/src/genome-hub/catalog";
import { parsePublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { MAX_PROJECT_TRACKS } from "./genomeProject/limits";
import { display, portableGenome, record } from "./genomeProject/model";

function publicHttps(value: unknown) {
  // Reject credentials (even an empty user name) before URL normalization.
  const { url } = parsePublicFasta({ url: value });
  if (!/^https:\/\//i.test(url)) throw new Error("Expected HTTPS.");
  return url;
}

export function normalizeAssemblyUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(publicHttps(input.trim()));
    if (!/\.json$/i.test(url.pathname)) throw new Error();
  } catch {
    // URL parser errors can include the address and private tokens.
    throw new Error("Use a public HTTPS assembly URL ending in .json without credentials, a query string or a fragment.");
  }
  if (url.pathname.endsWith("/index.json")) throw new Error("Choose the assembly file beside index.json, such as demo-v1.json.");
  return url.href;
}

function geneTrack(input: unknown) {
  if (!record(input) || !record(input.options) ||
      typeof input.name !== "string" || !/^[\w.-]+\.refbed\.gz$/i.test(input.name)) {
    throw new Error("Expected an exported refBed track.");
  }
  const { label, flip, options } = display(input);
  return {
    type: "refbed", name: input.name, label, flip,
    url: publicHttps(input.url), indexUrl: publicHttps(input.indexUrl),
    options: { ...options, searchIndex: publicHttps(input.options.searchIndex) },
  };
}

// A link from an unknown sender is only allowed to install what the Browser’s
// GenomeHub exporter can write. Rebuild each field, including both track lists,
// so unknown services, scripts and arbitrary options can never travel with it.
function exportedAssembly(input: unknown): IGenome {
  if (!record(input) || !Array.isArray(input.defaultTracks) ||
      input.defaultTracks.length > MAX_PROJECT_TRACKS + 1 || input.name !== input.id) {
    throw new Error("Expected a single exported assembly.");
  }
  const genome = portableGenome(input);
  const genes = input.defaultTracks.slice(1).map(geneTrack);
  const checked = {
    ...genome,
    defaultTracks: [...(genome.defaultTracks ?? []), ...genes],
    annotationTracks: { ...genome.annotationTracks, Genes: genes },
  };
  if (!isEqual(input, checked)) throw new Error("Unexpected fields in the GenomeHub assembly.");
  return checked;
}

/** Fetch the definition alone. Leave all data requests and registration to the caller. */
export async function readHostedAssembly(input: string, signal: AbortSignal): Promise<IGenome> {
  signal.throwIfAborted();
  const url = normalizeAssemblyUrl(input);
  let data: unknown;
  try {
    data = await readGenomeJson(url, signal);
  } catch {
    signal.throwIfAborted();
    throw new Error("Could not read the assembly. Check that the JSON file is public, allows cross-origin requests (CORS) and is at most 8 MiB.");
  }
  signal.throwIfAborted();
  try {
    return exportedAssembly(data);
  } catch {
    throw new Error("Use the assembly JSON from a Browser GenomeHub export. Check the chromosome list, opening region and public file URLs.");
  }
}
