import { getGenomeConfig, type IGenome } from "wuepgg3-track";
import type { RootState } from "./redux/createStore";
import { selectCurrentSessionId } from "./redux/slices/browserSlice";
import { siteCatalog } from "./genomeCatalog";

let lastOpen = 0;

// A slow lookup must not take a user back from a newer link or local session.
export function beginSessionOpen(getState: () => RootState) {
  const request = ++lastOpen;
  const initialId = selectCurrentSessionId(getState());
  return () => request === lastOpen && initialId === selectCurrentSessionId(getState());
}

// A local custom genome can share its ID with an advertised assembly.
export function matchesCustomGenome(installed: IGenome, chromosomes?: IGenome["chromosomes"] | null) {
  return installed && (!chromosomes || (
    chromosomes.length === installed.chromosomes.length &&
    installed.chromosomes.every(({ name, length }, i) =>
      name === chromosomes[i]?.name && length === chromosomes[i]?.length)
  ));
}

// A shared view can name an assembly, never a source URL. Only the site's
// catalog can authorize a remote lookup. Custom genomes are resolved locally.
export async function sessionGenome(id: string) {
  return siteCatalog?.has(id) ? siteCatalog.load(id) : getGenomeConfig(id);
}
