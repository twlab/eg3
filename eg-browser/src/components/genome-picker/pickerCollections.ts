import type { SpeciesInfo } from "wuepgg3-track";

export interface PickerCollection {
  key: string;
  label: string;
  source: "hub" | "uploads" | "personal";
  genomes: SpeciesInfo[];
}

export function pickerCollections(
  hubs: Record<string, SpeciesInfo[]>,
  labels: Record<string, string> | undefined,
  personal: Record<string, SpeciesInfo[]>,
  uploads: SpeciesInfo[],
): PickerCollection[] {
  const groups: PickerCollection[] = [];
  if (uploads.length) {
    groups.push({
      key: "CUSTOM_GENOMES", label: "CUSTOM GENOMES", source: "uploads", genomes: uploads,
    });
  }
  for (const [key, genomes] of Object.entries(hubs)) {
    groups.push({ key, label: labels?.[key] ?? key.replace(/_/g, " "), source: "hub", genomes });
  }
  // A user may choose a collection name that is also a site hub ID or label.
  const hubLabels = new Set(groups.map(group => group.label));
  for (const [name, genomes] of Object.entries(personal)) {
    groups.push({
      key: "local:" + name,
      label: hubLabels.has(name) ? name + " (personal)" : name,
      source: "personal",
      genomes,
    });
  }
  return groups;
}

export function restoreSelection(
  groups: PickerCollection[],
  saved: string[],
  defaultHubId: string,
) {
  const keys = new Set(groups.map(group => group.key));
  const selected = new Set<string>();
  for (const key of saved) {
    if (keys.has(key)) selected.add(key);
    else if (key === "Tree_of_Life") selected.add(defaultHubId);
    else if (key === "Pedigree_T2T" && keys.has("t2t-pedigree")) selected.add("t2t-pedigree");
    else if (key === "t2t-pedigree" && keys.has("Pedigree_T2T")) selected.add("Pedigree_T2T");
    else if (keys.has("local:" + key)) selected.add("local:" + key);
  }
  if (!selected.size) selected.add(defaultHubId);
  return selected;
}

export function filterCollections(
  groups: PickerCollection[],
  selected: Set<string>,
  query: string,
) {
  const term = query.trim().toLowerCase();
  if (!term) return groups.filter(group => selected.has(group.key));

  const matches: PickerCollection[] = [];
  for (const group of groups) {
    if (group.source !== "hub" && !selected.has(group.key)) continue;
    const label = group.label.toLowerCase();
    if (group.source === "hub" && (label === term || label.startsWith(term + " "))) {
      matches.push(group);
      continue;
    }
    const genomes: SpeciesInfo[] = [];
    for (const genome of group.genomes) {
      if (genome.name.toLowerCase().includes(term) || genome.population?.toLowerCase().includes(term) ||
          genome.scientificName?.toLowerCase().includes(term)) {
        genomes.push(genome);
      } else {
        // An accession match may be far beyond the first page of a species.
        const assemblies = genome.assemblies.filter(id => id.toLowerCase().includes(term));
        if (assemblies.length) genomes.push({ ...genome, assemblies });
      }
    }
    if (genomes.length) matches.push({ ...group, genomes });
  }
  return matches;
}
