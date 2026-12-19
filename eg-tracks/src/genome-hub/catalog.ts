import type { Genome as Species } from "../models/genomes/allGenomes";
import { isSiteAssemblyId } from "./SiteGenome";

export async function readGenomeJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let limit = 8 * 1024 * 1024;
  const timeout = AbortSignal.timeout(5000);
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
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      limit -= value.byteLength;
      if (limit < 0) throw new Error("Genome data too large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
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
  for (const hub of hubs) {
    if (!object(hub) || !isSiteAssemblyId(hub.id) || hub.id === "CUSTOM_GENOMES" ||
        hub.id in collections || !label(hub.label) || !Array.isArray(hub.species) ||
        !hub.species.length) {
      throw new Error("Invalid or repeated genome hub");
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
  return { collections, labels, defaultHubId, ids };
}
