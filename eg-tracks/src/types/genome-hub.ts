import type { PublicFasta } from "../genome-hub/publicFasta";

export interface SnpSearchConfig {
  species: string;
  assembly: string;
}

export interface IGenome {
  id: uuid;
  name: string;
  group?: string;
  chromosomes: { name: string; length: number }[];
  cytobands?: any;
  defaultRegion?: any;
  defaultTracks?: any[];
  publicHubList?: any[];
  publicHubData?: any;
  annotationTracks?: any;
  twoBitURL?: string;
  publicFasta?: PublicFasta;
  snpSearch?: false | SnpSearchConfig;
  customGenome?: boolean | null;
}

export interface IGenomeHubSource {
  listGenomes(): Promise<IGenome[]>;

  getGenomeById(id: uuid): Promise<IGenome>;

  putGenome(genome: IGenome): Promise<uuid>;

  deleteAllGenomes(): Promise<void>;

  deleteGenome(id: uuid): Promise<void>;
}

type uuid = string;
