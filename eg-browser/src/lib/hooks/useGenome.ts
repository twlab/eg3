import { useEffect, useState } from "react";
import {
  IGenome,
  GenomeSerializer,
  GenomeHubManager,
  getGenomeConfig,
} from "wuepgg3-track";
import { hasSiteGenome, type SiteCatalog } from "../genomeCatalog";

export async function readSessionGenome(
  genomeId: string,
  customGenome: boolean,
  catalog?: Pick<SiteCatalog, "load">,
) {
  // An uploaded assembly can reuse a site's ID. A missing catalog must never
  // silently change the coordinate system of a saved view or a Share link.
  if (customGenome) return GenomeHubManager.getInstance().getGenomeById(genomeId);
  const config = catalog ? await catalog.load(genomeId) : getGenomeConfig(genomeId);
  if (config?.genome) return GenomeSerializer.serialize(config);
  if (!catalog && hasSiteGenome(genomeId)) return null; // Inactive session row.
  throw new Error("The site's assembly is missing or invalid.");
}

export default function useGenome(
  genomeId: string,
  customGenome: boolean = false,
  // Only active views pass the catalog. Rendering the session list should
  // never download definitions for every previously opened genome.
  catalog?: Pick<SiteCatalog, "load">,
) {
  const [genome, setGenome] = useState<IGenome | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setGenome(null);
    if (!genomeId) return;

    void readSessionGenome(genomeId, customGenome, catalog).then(
      data => { if (!cancelled) setGenome(data); },
      error => { if (!cancelled) setError(error); },
    );
    return () => { cancelled = true; };
  }, [genomeId, customGenome, catalog]);

  return { genome: genome?.id === genomeId ? genome : null, error };
}
