import type { Genome as Species } from "../models/genomes/allGenomes";
import { isSiteAssemblyId } from "./SiteGenome";
import { isGenArkId } from "./genark.mjs";

export async function readGenomeJson(url: string, signal?: AbortSignal): Promise<unknown> {
  return JSON.parse(await readGenomeText(url, "json", signal));
}

// Some UCSC display names use Latin-1 even though the rest of the file
// is UTF-8. Recover only the affected lines and keep identifiers in the
// chromosome map and all site JSON strictly UTF-8.
function decodeGenArk(bytes: Uint8Array) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    return decoder.decode(bytes);
  } catch {
    const latin = new TextDecoder("windows-1252");
    const lines: string[] = [];
    for (let start = 0; start < bytes.length;) {
      const end = bytes.indexOf(10, start);
      const line = bytes.subarray(start, end < 0 ? bytes.length : end + 1);
      try { lines.push(decoder.decode(line)); }
      catch { lines.push(latin.decode(line)); }
      start += line.length;
    }
    return lines.join("");
  }
}

export async function readGenomeText(
  url: string, kind: "json" | "directory" | "hub" | "sizes" | "hprc", signal?: AbortSignal,
): Promise<string> {
  let limit = (kind === "directory" ? 16 : 8) * 1024 * 1024;
  const timeout = AbortSignal.timeout(kind === "json" ? 5000 : 30000);
  const response = await fetch(url, {
    cache: "no-cache",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok || !response.body) throw new Error("Missing genome data");
  // Content-Length may describe the compressed file. Bound the decoded bytes.
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  const chunks: Uint8Array[] | null = kind === "directory" || kind === "hub" ? [] : null;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      limit -= value.byteLength;
      if (limit < 0) throw new Error("Genome data too large");
      if (chunks) chunks.push(value);
      else text += decoder.decode(value, { stream: true });
    }
    if (!chunks) return text + decoder.decode();
    const bytes = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return decodeGenArk(bytes);
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function label(value: unknown): value is string {
  return typeof value === "string" && value.length <= 240 && value.trim().length > 0;
}

function readSpecies(input: unknown, seen: Set<string>, legacy: boolean): Species {
  if (!object(input)) throw new Error("Missing species");
  const { name, scientificName, assemblies } = input;
  const logoUrl = input.logoUrl ?? "";
  const color = input.color ?? "white";
  if (!label(name) || (scientificName !== undefined && !label(scientificName)) ||
      typeof color !== "string" || typeof logoUrl !== "string" ||
      !Array.isArray(assemblies) || !assemblies.length) {
    throw new Error("Invalid species");
  }
  if (logoUrl || legacy) {
    const url = new URL(logoUrl);
    if (!logoUrl.startsWith("https://") || url.username || url.password) {
      throw new Error("Expected a public HTTPS species logo");
    }
  }
  for (const id of assemblies) {
    if (!isSiteAssemblyId(id) || seen.has(id)) throw new Error("Invalid or repeated assembly ID in hub");
    seen.add(id);
  }
  return { name, scientificName, logoUrl, color, assemblies };
}

// Older R2 indexes copied six stale genbank_accession cells. The v1.1.0
// FASTA indexes agree with these GenArk pairs in phase order. See HPRC
// hprc_intermediate_assembly#22. Match both versions before changing order.
const verifiedR2Pairs = new Map<string, [string, string]>([
  ["HG01978", ["GCA_018472865.2", "GCA_018472845.2"]],
  ["HG02257", ["GCA_018466845.2", "GCA_018466835.2"]],
  ["HG03516", ["GCA_018469425.2", "GCA_018469415.2"]],
]);

function readHprcPairs(input: unknown): Species[] {
  if (!object(input) || !Object.keys(input).length) throw new Error("Missing HPRC sample pairs");
  const seen = new Set<string>();
  return Object.entries(input).map(([sample, pair]) => {
    if (!/^(HG|NA)(?:[0-9]{3}|[0-9]{5})$/.test(sample) || !object(pair)) throw new Error("Invalid HPRC sample");
    const { hap1, hap2, population } = pair;
    if (!isGenArkId(hap1) || !isGenArkId(hap2) || !hap1.startsWith("GCA_") || !hap2.startsWith("GCA_") ||
        (population !== undefined && (typeof population !== "string" || !/^[A-Z]{3}$/.test(population)))) {
      throw new Error("Invalid HPRC sample pair for " + sample);
    }
    const verified = verifiedR2Pairs.get(sample);
    const assemblies = verified && hap1 === verified[1] && hap2 === verified[0] ? [...verified] : [hap1, hap2];
    return { ...readSpecies({ name: sample, assemblies }, seen, false), population };
  });
}

// V1 mirrors the complete original picker. V2 allows arbitrary hub membership
// and references one canonical sibling JSON file per case-sensitive assembly ID.
export function parseGenomeIndex(index: unknown, legacyCollections?: Record<string, Species[]>) {
  if (!object(index)) throw new Error("Missing genome catalog");
  const legacy = index.schemaVersion === 1;
  let hubs: unknown;
  if (legacy) {
    if (!legacyCollections) throw new Error("Expected a version 2 genome catalog");
    const groups = index.collections;
    const keys = Object.keys(legacyCollections);
    if (!object(groups) || Object.keys(groups).length !== keys.length) {
      throw new Error("Missing collections");
    }
    hubs = keys.map(id => ({ id, label: id.replace(/_/g, " "), species: groups[id] }));
  } else if (index.schemaVersion === 2) {
    hubs = index.hubs;
  }

  if (!Array.isArray(hubs) || !hubs.length) throw new Error("Missing genome hubs");
  const collections: Record<string, Species[]> = Object.create(null);
  const labels: Record<string, string> = Object.create(null);
  const ids = new Set<string>();
  let ucscGenArk = false;
  let hprc: Species[] | undefined;
  for (const hub of hubs) {
    if (!object(hub) || !isSiteAssemblyId(hub.id) || hub.id === "CUSTOM_GENOMES" ||
        hub.id in collections || !label(hub.label) || !Array.isArray(hub.species) ||
        !hub.species.length) {
      throw new Error("Invalid or repeated genome hub");
    }
    if (!legacy && hub.ucscGenArk !== undefined) {
      if (typeof hub.ucscGenArk !== "boolean") throw new Error("Expected a boolean ucscGenArk setting");
      if (hub.ucscGenArk) ucscGenArk = true;
    }
    if (!legacy && hub.ucscGenArk === true && hub.hprcRelease2 !== undefined) {
      if (hprc) throw new Error("Repeated HPRC collection");
      hprc = readHprcPairs(hub.hprcRelease2);
    }
    const seen = new Set<string>();
    const species = hub.species.map(item => readSpecies(item, seen, legacy));
    collections[hub.id] = species;
    labels[hub.id] = hub.label;
    for (const id of seen) {
      if (legacy && ids.has(id)) throw new Error("Repeated assembly in legacy catalog");
      ids.add(id);
    }
  }

  if (legacy && legacyCollections) {
    const expected = Object.values(legacyCollections).flatMap(
      group => group.flatMap(species => species.assemblies),
    );
    if (expected.length !== ids.size || !expected.every(id => ids.has(id))) {
      throw new Error("Legacy catalog must include every built-in assembly");
    }
  }
  const defaultHubId: unknown = legacy ? "Tree_of_Life" : index.defaultHubId ?? hubs[0].id;
  if (typeof defaultHubId !== "string" || !(defaultHubId in collections)) {
    throw new Error("Unknown default hub");
  }
  return { collections, labels, defaultHubId, ids, ucscGenArk, hprc };
}
