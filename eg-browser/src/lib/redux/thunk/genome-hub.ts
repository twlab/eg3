import { GenomeHubManager, IGenome } from "wuepgg3-track";
import { createAsyncThunk } from "@reduxjs/toolkit";
import {
  setCustomGenomes,
  setCustomGenomesLoadStatus,
} from "../slices/genomeHubSlice";

// Older JSON imports can omit the display name used by the sorted list.
function localGenomes(genomes: IGenome[]) {
  return setCustomGenomes(genomes.map(g => g.name ? g : { ...g, name: g.id }));
}

export const refreshLocalGenomes = createAsyncThunk(
  "genome-hub/refresh",
  async (_, thunkApi) => {
    thunkApi.dispatch(setCustomGenomesLoadStatus("loading"));

    const genomeHubManager = GenomeHubManager.getInstance();

    try {
      const customGenomes = await genomeHubManager.listCustomGenomes();
      thunkApi.dispatch(localGenomes(customGenomes));
      thunkApi.dispatch(setCustomGenomesLoadStatus("success"));
    } catch {
      thunkApi.dispatch(setCustomGenomesLoadStatus("failed"));
    }
  },
);

export const createLocalGenome = createAsyncThunk(
  "genome-hub/create",
  async (genome: IGenome, thunkApi) => {
    let genomes: IGenome[];
    try {
      genomes = await GenomeHubManager.getInstance().createGenome(genome);
    } catch (error) {
      if (error instanceof Error && error.name === "ConstraintError") {
        throw new Error(`A genome with ID "${genome.id}" already exists on this device. Choose a different ID.`);
      }
      if (error instanceof Error && error.name === "QuotaExceededError") {
        throw new Error("There is not enough browser storage to save this genome. Free some space and try again.");
      }
      throw new Error("Could not save this genome. Allow browser storage for this site and try again.");
    }
    thunkApi.dispatch(localGenomes(genomes));
    thunkApi.dispatch(setCustomGenomesLoadStatus("success"));
  },
);

export const updatePublicFasta = createAsyncThunk(
  "genome-hub/updatePublicFasta",
  async ({ genome, reference }: { genome: IGenome; reference?: IGenome["publicFasta"] }, thunkApi) => {
    const genomes = await GenomeHubManager.getInstance().updatePublicFasta(genome, reference);
    thunkApi.dispatch(localGenomes(genomes));
  },
);

export const addCustomGenome = createAsyncThunk(
  "genome-hub/add",
  async (genomes: IGenome[], thunkApi) => {
    const genomeHubManager = GenomeHubManager.getInstance();
    await Promise.all(
      genomes.map((genome) => genomeHubManager.putGenome(genome)),
    );
    thunkApi.dispatch(refreshLocalGenomes());
  },
);

export const addCustomGenomeRemote = createAsyncThunk(
  "genome-hub/add",
  async (iGenome: IGenome, thunkApi) => {
    const genomeHubManager = GenomeHubManager.getInstance();
    const genomeData = iGenome;

    await genomeHubManager.putGenome(genomeData);

    thunkApi.dispatch(refreshLocalGenomes());
  },
);
export const clearAllGenomes = createAsyncThunk(
  "genome-hub/clear-all",
  async (_, thunkApi) => {
    const genomeHubManager = GenomeHubManager.getInstance();
    await genomeHubManager.deleteAllGenomes();

    thunkApi.dispatch(refreshLocalGenomes());
  },
);

export const getBundle = createAsyncThunk(
  "genome-hub/clear-all",
  async (_, thunkApi) => {
    const genomeHubManager = GenomeHubManager.getInstance();
    await genomeHubManager.deleteAllGenomes();

    thunkApi.dispatch(refreshLocalGenomes());
  },
);

export const deleteCustomGenome = createAsyncThunk(
  "genome-hub/delete",
  async (genomeId: string, thunkApi) => {
    const genomeHubManager = GenomeHubManager.getInstance();
    await genomeHubManager.deleteGenome(genomeId);
    thunkApi.dispatch(refreshLocalGenomes());
  },
);
