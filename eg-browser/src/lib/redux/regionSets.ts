import isEqual from "lodash/isEqual";
import { generateUUID, type GenomeCoordinate, type IHighlightInterval } from "wuepgg3-track";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";
import { sessionPosition } from "../sessionPosition";
import type { AppDispatch, RootState } from "./createStore";
import { type BrowserSession, selectCurrentSession, updateCurrentSession } from "./slices/browserSlice";

// Highlights are offsets within one navigation context. Keep inactive offsets
// locally, separate from the active highlights sent in a shared view.
type Marks = { highlights: IHighlightInterval[] };
export type RegionSetMemory = {
  genome?: Marks & { position: GenomeCoordinate | null };
  sets: (Marks & { id: string })[];
};

function sameWindows(a: IRegionSet, b: IRegionSet) {
  const x = a.flankingStrategy, y = b.flankingStrategy;
  return (a.genomeName || a.genome?._name) === (b.genomeName || b.genome?._name)
    && !!a.noFlip === !!b.noFlip && x?.type === y?.type
    && x?.upstream === y?.upstream && x?.downstream === y?.downstream
    && isEqual(a.customChromosomes, b.customChromosomes)
    && Array.isArray(a.features) && Array.isArray(b.features)
    && a.features.length === b.features.length && a.features.every((item, i) => {
      const other = b.features[i];
      return item?.locus && other?.locus && item.name === other.name && item.strand === other.strand
        && item.locus.chr === other.locus.chr && item.locus.start === other.locus.start
        && item.locus.end === other.locus.end;
    });
}

// Old downloads sometimes omitted IDs or saved the selected set separately.
// Match the original definition before repairing IDs. A 3D view can also be
// independent of the list, even if it started as a copy of a saved set.
export function importRegionSets(saved: IRegionSet[] | null | undefined, active?: IRegionSet | null) {
  const list = Array.isArray(saved) ? saved.filter(set => set && typeof set === "object") : [];
  const matches = (set: IRegionSet) => set.name === active?.name && !!active && sameWindows(set, active);
  let selected = active ? list.indexOf(active) : -1;
  if (active && selected < 0) selected = list.findIndex(set => set.id === active.id && matches(set));
  if (active && selected < 0) selected = list.findIndex(matches);
  const ids = new Set<string>();
  const reserved = new Set(list.map(set => set.id));
  const regionSets = list.map((set, index) => {
    let id = set.id;
    if (typeof id !== "string" || !id || ids.has(id)) {
      id = "region-" + index;
      while (reserved.has(id)) id += "-";
    }
    ids.add(id);
    return id === set.id ? set : { ...set, id };
  });
  const selectedRegionSet = regionSets[selected] ?? (active && ids.has(active.id)
    ? { ...active, id: undefined } : active ?? null);
  return { regionSets, selectedRegionSet };
}

type Change =
  | { type: "view"; set: IRegionSet | null; coordinate: GenomeCoordinate | null }
  | { type: "save"; set: IRegionSet; original: IRegionSet | null; coordinate: GenomeCoordinate }
  | { type: "delete"; original: IRegionSet; coordinate: GenomeCoordinate };

// Older device sessions stored { coordinate } instead of a string.
function genomePosition(session: BrowserSession) {
  const region = sessionPosition(session) as GenomeCoordinate | { coordinate?: GenomeCoordinate } | null;
  return typeof region === "string" ? region : region?.coordinate ?? null;
}

function switchView(session: BrowserSession, set: IRegionSet | null, coordinate: GenomeCoordinate | null,
  discardCurrent = false): Partial<BrowserSession> {
  const old = session.selectedRegionSet;
  const memory = session.regionSetMemory;
  const genome = old ? memory?.genome : { position: genomePosition(session), highlights: session.highlights };
  const inactive = memory?.sets ?? [];
  const sets = inactive.filter(entry => entry.id !== old?.id && entry.id !== set?.id);
  if (!discardCurrent && old?.id && session.highlights?.length && session.regionSets?.some(s => s.id === old.id)) {
    sets.push({ id: old.id, highlights: session.highlights });
  }
  const position = set ? coordinate : genome?.position ?? coordinate;
  const marks = set ? inactive.find(entry => entry.id === set.id) : genome;
  return {
    selectedRegionSet: set, userViewRegion: position, viewRegion: position, overrideViewRegion: null,
    highlights: marks?.highlights ?? [],
    regionSetMemory: set || sets.length ? { genome: set ? genome : undefined, sets } : undefined,
  };
}

// Keep the collection, position and active marks in a single undo step.
// Resolve edits by original object, never by an index that could have moved.
export const changeRegionSet = (sessionId: string, change: Change) =>
  (dispatch: AppDispatch, getState: () => RootState) => {
    const session = selectCurrentSession(getState());
    if (!session || session.id !== sessionId) return;
    const sets = session.regionSets ?? [];
    if (change.type === "view") {
      if (change.set?.id && !sets.includes(change.set)) return;
      if (!change.set && !session.selectedRegionSet) return;
      dispatch(updateCurrentSession(switchView(session, change.set, change.coordinate)));
      return;
    }
    if (!change.original) {
      if (change.type === "save") {
        const id = generateUUID();
        dispatch(updateCurrentSession({ regionSets: [...sets, { ...change.set, id }] }));
        return id;
      }
      return;
    }
    const index = sets.indexOf(change.original);
    if (index < 0) return;
    const { id } = change.original;
    const replacement = change.type === "save" ? { ...change.set, id } : null;
    const regionSets = sets.slice();
    if (replacement) regionSets[index] = replacement;
    else regionSets.splice(index, 1);

    const changes: Partial<BrowserSession> = { regionSets };
    const active = !!id && id === session.selectedRegionSet?.id;
    if (replacement && sameWindows(change.original, replacement)) {
      if (active) changes.selectedRegionSet = replacement;
    } else if (active) {
      Object.assign(changes, switchView(session, replacement, change.coordinate, true));
    } else if (session.regionSetMemory) {
      const memory = session.regionSetMemory;
      changes.regionSetMemory = { ...memory, sets: memory.sets.filter(entry => entry.id !== id) };
    }
    dispatch(updateCurrentSession(changes));
  };
