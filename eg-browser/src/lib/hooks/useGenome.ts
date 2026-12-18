import { useEffect, useState } from "react";
import {
  IGenome,
  GenomeSerializer,
  GenomeHubManager,
  getGenomeConfig,
} from "wuepgg3-track";
import { siteCatalog, type SiteCatalog } from "../genomeCatalog";

export default function useGenome(
  genomeId: string,
  customGenome: boolean = false,
  // Only active views pass the catalog. Rendering the session list should
  // never download definitions for every previously opened genome.
  catalog?: SiteCatalog,
) {
  const [genome, setGenome] = useState<IGenome | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setGenome(null);
    if (!genomeId) return;

    async function read() {
      if (!customGenome) {
        const config = catalog ? await catalog.load(genomeId) : getGenomeConfig(genomeId);
        if (config?.genome) return GenomeSerializer.serialize(config);
        if (siteCatalog?.has(genomeId)) {
          if (!catalog) return null; // Inactive device-session row.
          throw new Error("The site's assembly file is missing or invalid.");
        }
      }
      return GenomeHubManager.getInstance().getGenomeById(genomeId);
    }
    void read().then(
      data => { if (!cancelled) setGenome(data); },
      error => { if (!cancelled) setError(error); },
    );
    return () => { cancelled = true; };
  }, [genomeId, customGenome, catalog]);

  return { genome: genome?.id === genomeId ? genome : null, error };
}
