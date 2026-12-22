import { isSiteAssemblyId } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { parsePublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { allDefaultGenomeCollections } from "wuepgg3-track/src/models/genomes/genomeRegistry";

export type HubOptions = { folder: string; label: string; species: string };

// The registry contains picker labels and IDs only. Keep the built-in
// chromosome maps and annotation data out of the project worker.
const bundled = new Set(Object.values(allDefaultGenomeCollections)
  .flatMap(groups => groups.flatMap(group => group.assemblies.map(id => id.toLowerCase()))));

export function hubFolder(folder: string): string {
  const root = folder.trim().replace(/\/+$/, "") + "/";
  const invalid = "Use a public HTTPS folder URL without credentials, spaces, a query string or a fragment.";
  if (!/^https:\/\//i.test(root)) throw new Error(invalid);
  if (/\.json\/$/i.test(root)) throw new Error("Enter the folder URL without the JSON filename.");
  try {
    // Apply the same host and credential checks as the portable DNA links.
    // Check the original text before URL normalization drops empty credentials.
    const { url } = parsePublicFasta({ url: root + "index.json" });
    return new URL(".", url).href;
  } catch {
    throw new Error(invalid);
  }
}

export function hubProblem(id: string, options: HubOptions): string {
  if (!isSiteAssemblyId(id) || id.toLowerCase() === "index" ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])($|\.)/i.test(id)) {
    return "Choose a valid assembly ID that can be used as a JSON filename. Avoid reserved names such as index.";
  }
  if (bundled.has(id.toLowerCase())) return "Choose an assembly ID different from the built-in genomes.";
  for (const [name, value] of [["hub label", options.label], ["species name", options.species]]) {
    if (!value.trim() || value.trim().length > 240 || /\p{Cc}/u.test(value)) {
      return "Use a " + name + " of 1–240 characters without line breaks.";
    }
  }
  try {
    hubFolder(options.folder);
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}
