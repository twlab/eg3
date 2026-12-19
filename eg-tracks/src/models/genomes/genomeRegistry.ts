import type { GenomeConfig } from "./GenomeConfig";

// The picker needs names and logos only. The standalone app populates this
// map on demand, while library consumers can still use synchronous lookups.
export const genomeNameToConfig: Record<string, GenomeConfig> = Object.create(null);

export interface Genome {
  name: string;
  scientificName?: string;
  population?: string;
  logoUrl: string;
  assemblies: string[];
  color: string;
}
export const Pedigree_T2T = [
  {
    name: "Human",
    logoUrl: "https://vizhub.wustl.edu/public/images/Human.png",
    assemblies: [
      "PAN010Mat",
      "PAN010Pat",
      "PAN011Mat",
      "PAN011Pat",
      "PAN027Mat",
      "PAN027Pat",
      "PAN028Mat",
      "PAN028Pat",
    ],
    color: "white",
  },
];
export const Tree_of_Life: Genome[] = [
  {
    name: "Human",
    logoUrl: "https://vizhub.wustl.edu/public/images/Human.png",
    assemblies: ["hg38", "hg19", "t2t-chm13-v2.0", "t2t-chm13-v1.1"],
    color: "white",
  },
  {
    name: "Chimp",
    logoUrl: "https://vizhub.wustl.edu/public/images/Chimp.png",
    assemblies: ["panTro6", "panTro5", "panTro4"],
    color: "white",
  },
  {
    name: "Gorilla",
    logoUrl: "https://vizhub.wustl.edu/public/gorGor3/Gorilla.png",
    assemblies: ["gorGor4", "gorGor3"],
    color: "yellow",
  },
  {
    name: "Gibbon",
    logoUrl: "https://vizhub.wustl.edu/public/nomLeu3/Gibbon.png",
    assemblies: ["nomLeu3"],
    color: "yellow",
  },
  {
    name: "Baboon",
    logoUrl: "https://vizhub.wustl.edu/public/papAnu2/Baboon.png",
    assemblies: ["papAnu2"],
    color: "yellow",
  },
  {
    name: "Rhesus",
    logoUrl: "https://vizhub.wustl.edu/public/rheMac8/Rhesus_macaque.png",
    assemblies: ["rheMac10", "rheMac8", "rheMac3", "rheMac2"],
    color: "yellow",
  },
  {
    name: "Marmoset",
    logoUrl: "https://vizhub.wustl.edu/public/calJac3/Marmoset.png",
    assemblies: ["mCalJa1.2.pat.X", "calJac4", "calJac3"],
    color: "yellow",
  },
  {
    name: "Cow",
    logoUrl: "https://vizhub.wustl.edu/public/bosTau8/Cow.png",
    assemblies: ["bosTau8"],
    color: "yellow",
  },
  {
    name: "Sheep",
    logoUrl: "https://vizhub.wustl.edu/public/oviAri4/sheep.png",
    assemblies: ["oviAri4"],
    color: "yellow",
  },
  {
    name: "Pig",
    logoUrl: "https://vizhub.wustl.edu/public/susScr11/pig.png",
    assemblies: ["susScr11", "susScr3"],
    color: "white",
  },
  {
    name: "Rabbit",
    logoUrl: "https://vizhub.wustl.edu/public/oryCun2/rabbit.png",
    assemblies: ["oryCun2"],
    color: "yellow",
  },
  {
    name: "Dog",
    logoUrl: "https://vizhub.wustl.edu/public/canFam3/dog.png",
    assemblies: ["canFam6", "canFam3", "canFam2"],
    color: "yellow",
  },
  {
    name: "Mouse",
    logoUrl: "https://vizhub.wustl.edu/public/images/Mouse.png",
    assemblies: ["mm39", "mm10", "mm9", "mT2T-Y_v1.0"],
    color: "yellow",
  },
  {
    name: "Rat",
    logoUrl: "https://vizhub.wustl.edu/public/images/Rat.png",
    assemblies: ["rn7", "rn6", "rn4"],
    color: "white",
  },
  {
    name: "Opossum",
    logoUrl: "https://vizhub.wustl.edu/public/monDom5/opossum.png",
    assemblies: ["monDom5"],
    color: "white",
  },
  {
    name: "Chicken",
    logoUrl: "https://vizhub.wustl.edu/public/images/Chicken.png",
    assemblies: ["GRCg7w", "GRCg7b", "galGal6", "galGal5"],
    color: "yellow",
  },
  {
    name: "Frog",
    logoUrl: "https://vizhub.wustl.edu/public/xenTro10/frog.png",
    assemblies: ["xenTro10"],
    color: "white",
  },
  {
    name: "Zebrafish",
    logoUrl: "https://vizhub.wustl.edu/public/images/Zebrafish.png",
    assemblies: ["danRer11", "danRer10", "danRer7"],
    color: "yellow",
  },
  {
    name: "Spotted Gar",
    logoUrl: "https://vizhub.wustl.edu/public/lepOcu1/SpottedGar.png",
    assemblies: ["lepOcu1"],
    color: "white",
  },
  {
    name: "P. hawaiensis",
    logoUrl: "https://vizhub.wustl.edu/public/phaw5/phaw.png",
    assemblies: ["phaw5"],
    color: "white",
  },
  {
    name: "Fruit Fly",
    logoUrl: "https://vizhub.wustl.edu/public/images/Fruit%20fly.png",
    assemblies: ["dm6"],
    color: "white",
  },
  {
    name: "C.elegans",
    logoUrl: "https://vizhub.wustl.edu/public/images/C.elegans.png",
    assemblies: ["ce11"],
    color: "black",
  },
  {
    name: "Arabidopsis",
    logoUrl: "https://vizhub.wustl.edu/public/images/Arabidopsis.png",
    assemblies: ["araTha1"],
    color: "yellow",
  },
  {
    name: "Brapa",
    logoUrl: "https://vizhub.wustl.edu/public/b_chiifu_v3/brapa.png",
    assemblies: ["b_chiifu_v3"],
    color: "white",
  },
  {
    name: "Seahare",
    logoUrl: "https://vizhub.wustl.edu/public/aplCal3/seaHare.png",
    assemblies: ["aplCal3"],
    color: "white",
  },
  {
    name: "Yeast",
    logoUrl: "https://vizhub.wustl.edu/public/images/Yeast.png",
    assemblies: ["sacCer3"],
    color: "black",
  },
  {
    name: "P. falciparum",
    logoUrl: "https://vizhub.wustl.edu/public/images/Pfalciparum.png",
    assemblies: ["Pfal3D7"],
    color: "black",
  },
  {
    name: "Green Algae",
    logoUrl:
      "https://vizhub.wustl.edu/public/Creinhardtii506/Creinhardtii506.png",
    assemblies: ["Creinhardtii5.6"],
    color: "yellow",
  },
  {
    name: "Virus",
    logoUrl: "https://vizhub.wustl.edu/public/virus/virus.png",
    assemblies: ["SARS-CoV-2", "MERS", "SARS", "Ebola", "hpv16"],
    color: "yellow",
  },
  {
    name: "Trypanosome",
    logoUrl: "https://vizhub.wustl.edu/public/trypanosome/trypanosome.png",
    assemblies: ["TbruceiTREU927", "TbruceiLister427"],
    color: "blue",
  },
];
export const allDefaultGenomeCollections = {
  Tree_of_Life,
  Pedigree_T2T,
};

// Only assemblies opened from the standalone site's trusted catalog are
// available to synchronous readers (regions, live presentations and sessions).
// A new catalog gets a new map, so outstanding reads cannot repopulate it.
let siteAssemblies: ReadonlyMap<string, GenomeConfig> | undefined;
export function setSiteAssemblies(assemblies?: ReadonlyMap<string, GenomeConfig>) {
  siteAssemblies = assemblies;
}

export function getGenomeConfig(genomeName: string): GenomeConfig | null {
  const config = siteAssemblies?.get(genomeName) ?? genomeNameToConfig[genomeName];
  return config ? { ...config } : null;
}

export function getSpeciesInfo(
  genomeName: string,
  collections: Record<string, Genome[]> = allDefaultGenomeCollections,
) {
  for (const genomeList of Object.values(collections)) {
    for (const genome of genomeList) {
      if (genome.assemblies.includes(genomeName)) {
        return { name: genome.name, logo: genome.logoUrl, color: genome.color };
      }
    }
  }
  return { name: "", logo: "", color: "" };
}
