import type { BrowserSession } from "./redux/slices/browserSlice";
import type { AppDispatch } from "./redux/createStore";
import type { GenomeCoordinate, ITrackModel } from "wuepgg3-track";
import { isBrowserView, isPrivateField } from "../../../backend/api/view.mjs";
import { readArchive, writeArchive } from "./genomeProject/archive";
import { downloadBlob } from "./figureDownload";
import { localCopy } from "./openOnlineSession";
import { sessionPosition } from "./sessionPosition";
import { shareableView } from "./shareableView";

// A different format from a genome project or a Firebase bundle. Keep each
// view usable on its own with the ordinary JSON importer. Names never use
// user text, so two identical titles cannot overwrite one another.
const format = "eg3-session-backup";
const version = 1;
const maxCount = 300;
const maxBytes = 16 * 1024 * 1024;
const tooLarge = "A backup can hold up to 300 sessions and 16 MiB. Choose fewer sessions.";
const invalid = "Choose an original EG3 session backup ZIP. The file is damaged or has a different format.";
const member = (index: number) => "session-" + String(index + 1).padStart(3, "0") + ".json";

// JSON serialization of a browser File leaves an empty object. Preserve
// that reconnectable slot and the number of sidecars, never a file or handle.
function clean(key: string, value: unknown) {
  if (["__proto__", "prototype", "constructor"].includes(key) || isPrivateField(key, value) ||
      /^(password|token|credentials|api[_-]?key|secret|fileHandle|directoryHandle)$/i.test(key)) return undefined;
  if (key === "fileObj" && value) return {};
  if (key === "files" && Array.isArray(value)) return value.map(() => ({}));
  if (typeof value === "string" && (
    /^(?:https?:)?\/\/[^/?#\s]*@/i.test(value) ||
    /[?&](?:token|access_token|auth|api[_-]?key|signature|x-amz-signature|x-goog-signature|sig)=/i.test(value)
  )) throw new Error("A track uses a link with credentials. Remove the link or exclude this session.");
  return value;
}

// Validate nested tracks using the same schema as an online view. The only
// extra fields allowed here are the local-file slots above.
function withoutFiles(track: ITrackModel): object {
  if (track.files != null && !Array.isArray(track.files)) throw new Error(invalid);
  return { ...track, files: undefined, fileObj: undefined, tracks: track.tracks?.map(withoutFiles) };
}

function snapshot(row: BrowserSession): Omit<BrowserSession, "id"> {
  const region = (row.selectedRegionSet ? row.userViewRegion || row.viewRegion : sessionPosition(row)) as
    GenomeCoordinate | { coordinate?: GenomeCoordinate } | null;
  const position = typeof region === "string" ? region : region?.coordinate ?? null;
  return {
    ...shareableView(row),
    viewRegion: position,
    userViewRegion: position,
    overrideViewRegion: null,
    tracks: row.tracks,
  };
}

function checkView(view: BrowserSession) {
  const validSet = (set: BrowserSession["regionSets"][number]) => {
    const genome = set?.genomeName || set?.genome?._name;
    return typeof genome === "string" && !!genome.trim() && typeof set.name === "string" &&
      Array.isArray(set.features) && set.features.every(feature => typeof feature?.locus?.chr === "string" &&
        Number.isFinite(feature.locus.start) && Number.isFinite(feature.locus.end));
  };
  if (!view?.viewRegion || view.overrideViewRegion != null || !Array.isArray(view.tracks) ||
      !isBrowserView({ ...view, tracks: view.tracks.map(withoutFiles) }) ||
      (view.customGenome != null && typeof view.customGenome !== "boolean") ||
      (view.customGenome && !view.chromosomes?.length) ||
      view.chromosomes?.some(chr => typeof chr?.name !== "string" || !Number.isSafeInteger(chr.length) || chr.length <= 0) ||
      (view.selectedRegionSet != null && !validSet(view.selectedRegionSet)) ||
      view.regionSets?.some(set => !validSet(set)) ||
      view.highlights?.some(mark => !Number.isFinite(mark?.start) || !Number.isFinite(mark.end)) ||
      view.metadataTerms?.some(term => typeof term !== "string")) throw new Error(invalid);
}

export async function writeSessionBackup(rows: BrowserSession[]) {
  if (!rows.length) throw new Error("Select at least one session.");
  if (rows.length > maxCount) throw new Error(tooLarge);
  const entries = new Map<string, File>();
  const manifest = JSON.stringify({ format, version, count: rows.length });
  entries.set("manifest.json", new File([manifest], "manifest.json"));
  let size = 0;
  rows.forEach((row, index) => {
    const name = member(index);
    try {
      const json = JSON.stringify(snapshot(row), clean);
      checkView(JSON.parse(json));
      const file = new File([json], name);
      entries.set(name, file);
      size += file.size;
    } catch (error) {
      const reason = error instanceof Error && error.message !== invalid ? error.message : "Check the session and its tracks.";
      throw new Error("Cannot back up “" + (row.title || row.genomeId) + "”. " + reason);
    }
    if (size > maxBytes) throw new Error(tooLarge);
  });
  const zip = await writeArchive(entries);
  if (zip.size > maxBytes) throw new Error(tooLarge);
  return zip;
}

// No genome or track requests, Redux updates or local writes during preview.
export async function readSessionBackup(file: File): Promise<BrowserSession[]> {
  if (file.size > maxBytes) throw new Error(tooLarge);
  try {
    const entries = await readArchive(file);
    const manifest = JSON.parse(await entries.get("manifest.json")!.text());
    if (manifest.format !== format || manifest.version !== version ||
        manifest.count !== entries.size - 1 || !manifest.count || manifest.count > maxCount) throw new Error(invalid);
    const rows: BrowserSession[] = [];
    for (let i = 0; i < manifest.count; i++) {
      const view = JSON.parse(await entries.get(member(i))!.text(), clean);
      checkView(view);
      // A preview ID is never used as a storage key. Reapply the allowlist
      // even when someone has supplied their own ZIP.
      rows.push({ ...snapshot(view), id: member(i) });
    }
    return rows;
  } catch {
    throw new Error(invalid);
  }
}

// Resolve only the selected genomes. localCopy checks the site's catalog
// or an installed custom chromosome map, without installing from the ZIP.
export async function prepareSessionRestore(dispatch: AppDispatch, rows: BrowserSession[], existing: BrowserSession[]) {
  if (!rows.length) throw new Error("Select at least one session.");
  const titles = new Set(existing.map(row => row.title?.trim() || row.genomeId));
  const copies: BrowserSession[] = [];
  for (const row of rows) {
    const title = row.title?.trim() || row.genomeId;
    let unique = title;
    for (let n = 1; titles.has(unique); n++) {
      unique = title + (n === 1 ? " (restored)" : " (restored " + n + ")");
    }
    titles.add(unique);
    try {
      const copy = await localCopy(dispatch, row);
      copies.push({ ...copy, title: unique, bundleId: null });
    } catch {
      const hint = row.customGenome
        ? "Install the matching custom genome or open its genome project first."
        : "Check that this assembly is available on this site.";
      throw new Error("Cannot restore “" + title + "” (" + row.genomeId + "). " + hint + " You can also uncheck it and try again.");
    }
  }
  return copies;
}

export async function downloadSessionBackup(sessions: BrowserSession[], isOpen: () => boolean) {
  const zip = await writeSessionBackup(sessions);
  if (isOpen()) downloadBlob(zip, "eg-session-backup-" + new Date().toISOString().slice(0, 10) + ".zip");
}
