import {
  allDefaultGenomeCollections,
  type Genome as Species,
} from "wuepgg3-track/src/models/genomes/allGenomes";
import { parseGenomeIndex as parseIndex } from "wuepgg3-track/src/genome-hub/catalog";

interface Hub {
  id: string;
  label: string;
  species: Species[];
}

export function parseGenomeIndex(index: unknown) {
  return parseIndex(index, allDefaultGenomeCollections);
}

export function builtInGenomeHubs() {
  const hubs: Hub[] = [
    { id: "default", label: "Tree of Life", species: allDefaultGenomeCollections.Tree_of_Life },
    { id: "t2t-pedigree", label: "T2T Pedigree", species: allDefaultGenomeCollections.Pedigree_T2T },
  ];
  return { schemaVersion: 2, defaultHubId: "default", hubs };
}
