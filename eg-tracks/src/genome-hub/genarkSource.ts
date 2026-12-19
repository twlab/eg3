import { readGenomeText } from "./catalog";
import { genArkBase, isGenArkId, readGenArkAssembly } from "./genark.mjs";
import { parseGenArkDirectory, type GenArkEntry } from "./genarkDirectory";
import type { Genome as Species } from "../models/genomes/allGenomes";
import { parseSiteGenome } from "./SiteGenome";

const listing = "https://hgdownload.soe.ucsc.edu/hubs/UCSC_GI.assemblyHubList.txt";

// A catalog opts into this one provider. Neither the index nor a shared
// session supplies a host, file name, redirect or custom hub URL.
export function createGenArkSource(signal?: AbortSignal, hprc?: Species[]) {
  let pending: Promise<ReadonlyMap<string, GenArkEntry>> | undefined;

  function directory() {
    pending ??= readGenomeText(listing, "directory", signal)
      .then(parseGenArkDirectory)
      .catch(error => {
        pending = undefined;
        throw error;
      });
    return pending;
  }

  async function load(id: string) {
    if (!isGenArkId(id)) throw new Error("Expected a versioned GenArk accession");
    // A pinned pair in the site index already authorizes these two
    // accessions, so opening one does not require the full UCSC directory.
    const pair = hprc?.find(sample => sample.assemblies.includes(id));
    const name = pair?.name ?? (await directory()).get(id)?.name;
    if (!name) throw new Error("Assembly absent from UCSC GenArk");
    const base = genArkBase(id);
    const { data } = await readGenArkAssembly(
      (_, sizes) => sizes
        ? readGenomeText(base + id + ".chrom.sizes.txt", "sizes", signal)
        : readGenomeText(base + "hub.txt", "hub", signal),
      id, name,
    );
    signal?.throwIfAborted();
    return parseSiteGenome(data, id);
  }

  return { directory, load };
}
