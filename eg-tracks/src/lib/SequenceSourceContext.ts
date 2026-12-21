import { createContext } from "react";
import type { SequenceSource } from "../types";

// The navigator, ruler, and Dynseq use the same local reference. Keep the
// reader scoped to one viewer and out of serialized genomes and worker data.
export const SequenceSourceContext = createContext<SequenceSource | undefined>(undefined);
