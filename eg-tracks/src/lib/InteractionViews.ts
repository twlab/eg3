import { createContext } from "react";
import type { GenomeInteraction } from "../getRemoteData/GenomeInteraction";
import type DisplayedRegionModel from "../models/DisplayedRegionModel";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type TrackModel from "../models/TrackModel";

export interface InteractionSource {
  id: string;
  model: TrackModel;
  genome: GenomeConfig;
  data: readonly GenomeInteraction[];
  region: DisplayedRegionModel;
  width: number;
  window: { start: number; end: number };
}

export type InteractionMode = "circlet" | "chord";
export type InteractionRequest = { id: string; mode: InteractionMode };

// Only full browser instances supply the menu and registration callbacks.
// The old canvas may remain visible while a new locus is loading.
export const InteractionGenome = createContext<GenomeConfig | null>(null);
export const InteractionViews = createContext<{
  register: (source: InteractionSource) => () => void;
  open: (request: InteractionRequest) => void;
} | null>(null);
