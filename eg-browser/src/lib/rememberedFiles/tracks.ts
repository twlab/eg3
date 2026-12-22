import { isDisconnectedTrack } from "wuepgg3-track/src/lib/LocalFileRecoveryContext";
import type { ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "../redux/slices/browserSlice";

export type FileGroup = { key: string; files: File[] };
type Row = { track: ITrackModel; type: string; files: File[] };

// Device-only lookup keys. Never write them or storage handles to tracks.
export function sessionKey(session: Pick<BrowserSession, "id" | "createdAt" | "genomeId">) {
  return JSON.stringify([session.id, session.createdAt, session.genomeId]);
}

// Track order and display settings can change while permission is pending.
// Match the original row and file layout, including its data interpretation.
function localRows(session: Pick<BrowserSession, "tracks">) {
  const rows = new Map<string, Row>();
  const duplicates = new Set<string>();
  for (const track of session.tracks) {
    const type = track.type || track.filetype;
    if (track.url || track.indexUrl || track.tracks?.length ||
        !type || typeof type !== "string" || !track.name || track.id == null || track.id === "" ||
        (track.files != null && !Array.isArray(track.files))) continue;

    const files = track.files ?? [];
    if (files.length > 3 || (!track.fileObj && !files.length)) continue;
    const key = JSON.stringify([
      track.id, type.toLowerCase(), track.name, track.metadata?.genome,
      !!track.isText, track.textConfig?.subType, files.length,
    ]);
    if (rows.has(key)) duplicates.add(key);
    rows.set(key, { track, type: type.toLowerCase(), files });
  }
  // If an imported session reuses a row ID, don't guess which file belongs there.
  for (const key of duplicates) rows.delete(key);
  return rows;
}

// Use the same sidecar names and data-first order as localPairs/localHub.
// A hub's track name can differ from the data filename.
function validFiles(row: Row, files: unknown[]): files is File[] {
  if (!Array.isArray(files) || files.length !== (row.files.length || 1) ||
      typeof File === "undefined") return false;
  const [data, index, names] = files;
  if (!(data instanceof File)) return false;
  if (files.length === 1) return true;
  const suffix = row.type === "bam" ? ".bai" : ".tbi";
  return index instanceof File && index.name === data.name + suffix &&
    (files.length === 2 || (row.type === "refbed" && names instanceof File &&
      names.name === data.name + ".names.tsv.gz"));
}

export function trackGroups(session: BrowserSession) {
  const groups: (FileGroup & { label: string })[] = [];
  for (const [key, row] of localRows(session)) {
    const { track } = row;
    const files = row.files.length ? row.files : [track.fileObj];
    if ((track.fileObj && track.fileObj !== files[0]) || !validFiles(row, files)) continue;
    groups.push({ key, label: track.options?.label || track.label || track.name, files });
  }
  return groups;
}

function missingRows(session: Pick<BrowserSession, "tracks">) {
  const rows = localRows(session);
  for (const [key, { track }] of rows) {
    if (!isDisconnectedTrack(track)) rows.delete(key);
  }
  return rows;
}

export function missingById(session: Pick<BrowserSession, "tracks">) {
  const byId = new Map<string, { key: string; track: ITrackModel } | null>();
  const rows = missingRows(session);
  for (const [key, { track }] of rows) {
    const id = String(track.id);
    byId.set(id, byId.has(id) ? null : { key, track });
  }
  return { byId, byKey: rows };
}

export function missingGroups(session: BrowserSession) {
  const checks = new Map<string, (files: File[]) => boolean>();
  for (const [key, row] of missingRows(session)) {
    checks.set(key, files => validFiles(row, files));
  }
  return checks;
}

export function placeholderKeys(session: BrowserSession): string[] {
  return [...missingRows(session).keys()];
}

export function restoreTracks(session: Pick<BrowserSession, "tracks">, groups: FileGroup[]): ITrackModel[] {
  const rows = missingRows(session);
  const updates = new Map<ITrackModel, ITrackModel>();
  for (const { key, files } of groups) {
    const row = rows.get(key);
    if (!row || !validFiles(row, files)) continue;
    // Local refBed search requires fileObj and files[0] to be identical.
    updates.set(row.track, { ...row.track, fileObj: files[0], ...(row.files.length && { files }) });
  }
  return updates.size ? session.tracks.map(track => updates.get(track) ?? track) : session.tracks;
}
