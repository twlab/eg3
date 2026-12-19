import { isGenArkId } from "./genark.mjs";

export interface GenArkEntry {
  id: string;
  assembly: string;
  scientificName: string;
  name: string;
  clade: string;
  legacy: boolean;
}

/** UCSC_GI.assemblyHubList.txt has six required columns and may append more. */
export function parseGenArkDirectory(text: string): Map<string, GenArkEntry> {
  if (text.trimStart().startsWith("<")) throw new Error("Expected a GenArk directory, received HTML");
  const directory = new Map<string, GenArkEntry>();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const [id, assembly, scientificName, name, taxonId, group] =
      line.split("\t", 6).map(field => field.trim());
    if (!isGenArkId(id) || directory.has(id) || !group || !/^[1-9]\d*$/.test(taxonId) ||
        ![assembly, scientificName, name].every(field => field && field.length <= 240)) continue;
    const match = /^([a-zA-Z][\w-]*)(\(L\))?$/.exec(group);
    if (!match) continue;
    directory.set(id, { id, assembly, scientificName, name, clade: match[1], legacy: !!match[2] });
  }
  if (!directory.size) throw new Error("No valid assemblies in the GenArk directory");
  return directory;
}

export function searchGenArk(
  directory: ReadonlyMap<string, GenArkEntry>,
  query: string,
  clade: string,
): GenArkEntry[] {
  const term = query.trim().toLowerCase();
  const accession = term.toUpperCase();
  const exact: GenArkEntry[] = [];
  const current: GenArkEntry[] = [];
  const legacy: GenArkEntry[] = [];
  // Partition in one pass, preserving UCSC order within each group.
  for (const entry of directory.values()) {
    if (clade && entry.clade !== clade) continue;
    if (entry.id === accession) {
      exact.unshift(entry);
      continue;
    }
    if (!term) {
      (entry.legacy ? legacy : current).push(entry);
      continue;
    }
    const name = entry.name.toLowerCase();
    const species = entry.scientificName.toLowerCase();
    const assembly = entry.assembly.toLowerCase();
    // The common name often ends with a parenthesized strain or release.
    if (!entry.legacy && (name === term || name.startsWith(term + " (") || species === term || assembly === term)) {
      exact.push(entry);
    } else if (entry.id.includes(accession) || name.includes(term) || species.includes(term) || assembly.includes(term)) {
      (entry.legacy ? legacy : current).push(entry);
    }
  }
  return exact.concat(current, legacy);
}
