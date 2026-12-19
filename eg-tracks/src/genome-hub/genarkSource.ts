import { readGenomeText } from "./catalog";
import { genArkBase, isGenArkId, readGenArkAssembly } from "./genark.mjs";
import { parseGenArkDirectory, type GenArkEntry } from "./genarkDirectory";
import { parseSiteGenome } from "./SiteGenome";

const listing = "https://hgdownload.soe.ucsc.edu/hubs/UCSC_GI.assemblyHubList.txt";

// A catalog opts into this one provider. Neither the index nor a shared
// session supplies a host, file name, redirect or custom hub URL.
export function createGenArkSource(signal?: AbortSignal) {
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
    const entry = (await directory()).get(id);
    if (!entry) throw new Error("Assembly absent from UCSC GenArk");
    const base = genArkBase(entry.id);
    const { data } = await readGenArkAssembly(
      (_, sizes) => sizes
        ? readGenomeText(base + entry.id + ".chrom.sizes.txt", "sizes", signal)
        : readGenomeText(base + "hub.txt", "hub", signal),
      entry.id, entry.name,
    );
    signal?.throwIfAborted();
    return parseSiteGenome(data, id);
  }

  return { directory, load };
}
