import { loadLegacyView } from "./legacyView";
import { beginSessionOpen, localCopy } from "./openOnlineSession";
import { SessionError } from "./onlineSessions";
import type { AppDispatch, RootState } from "./redux/createStore";
import { selectSessionById, setCurrentSession, upsertSession } from "./redux/slices/browserSlice";
import { showNotice } from "./redux/slices/utilitySlice";
import { siteConfig } from "./siteConfig";

let initialBundle: string | undefined;

// New #session / #shared links take priority. Consume the old query before
// analytics mounts, including ?genome= on some old links. Reload then
// restores the edited local copy instead of fetching the original again.
export function captureLegacyBundle() {
  if (!siteConfig.legacyBundles) return;
  const params = new URLSearchParams(window.location.search);
  const ids = [...params.getAll("bundle"), ...params.getAll("bundleId")];
  if (!ids.length) return;
  initialBundle = ids.every(id => id === ids[0]) ? ids[0] : "";
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.hash);
}

export function takeLegacyBundle() {
  const id = initialBundle;
  initialBundle = undefined;
  return id;
}

export function legacyAvailable() {
  const config = siteConfig.legacyBundles;
  return siteConfig.sessionProvider === "api" && !!config && Date.now() < Date.parse(config.readUntil);
}

type Entry = { label: string; source: unknown; localId?: string };
type Bundle = { entries: Entry[]; selected: number };

// Hold the most recent bundle only for this page. A bundle can contain many
// large views. Persist just the ones the user opens, each with a fresh ID.
let current: Bundle | undefined;

export function legacyChoices(localId: string) {
  if (!current || !legacyAvailable()) return;
  const index = current.entries.findIndex(e => e.localId === localId);
  if (index >= 0) return { index, labels: current.entries.map(e => e.label) };
}

function checkAccess() {
  const config = siteConfig.legacyBundles;
  if (!config || !legacyAvailable()) {
    throw new SessionError("Legacy bundle access has ended on this site. You can still import an exported session JSON file.");
  }
  return config;
}

async function readBundle(id: string): Promise<Bundle> {
  const config = checkAccess();
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new SessionError("Invalid legacy bundle ID.");
  // A single read of one path. No Firebase SDK, keys, listing or write calls.
  const response = await fetch(`${config.databaseUrl}/sessions/${id}.json`, {
    method: "GET", credentials: "omit", redirect: "error",
    cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error();
  const bundle = await response.json();
  const views = bundle?.sessionsInBundle;
  if (!views || typeof views !== "object") throw new Error();
  const keys = Object.keys(views).filter(key => views[key] && typeof views[key] === "object");
  if (!keys.length) throw new Error();
  const entries = keys.map((key, index) => {
    const source = views[key];
    const label = source.label || source.state?.title;
    return { label: typeof label === "string" ? label : `View ${index + 1}`, source };
  });
  return { entries, selected: bundle.currentId == null ? 0 : keys.indexOf(String(bundle.currentId)) };
}

// The label is for navigation only. Only a validated view, stripped of all
// original session identifiers, can become a local session.
async function openEntry(dispatch: AppDispatch, getState: () => RootState,
    active: () => boolean, bundle: Bundle, index: number) {
  const entry = bundle.entries[index];
  if (!entry) throw new Error();
  if (entry.localId && selectSessionById(getState(), entry.localId)) {
    dispatch(setCurrentSession(entry.localId));
    return;
  }
  const view = await loadLegacyView(entry.source);
  if (!active()) return;
  const session = await localCopy(dispatch, view);
  if (!active()) return;
  checkAccess();
  entry.localId = session.id;
  current = bundle;
  dispatch(upsertSession(session));
  dispatch(setCurrentSession(session.id));
}

export async function chooseLegacyView(dispatch: AppDispatch, getState: () => RootState, index: number) {
  checkAccess();
  if (!current) return;
  try {
    await openEntry(dispatch, getState, beginSessionOpen(getState), current, index);
  } catch (error) {
    if (error instanceof SessionError) throw error;
    throw new SessionError("Could not open this view. Try another entry in the bundle.");
  }
}

export async function openLegacyBundle(dispatch: AppDispatch, getState: () => RootState, id: string) {
  const active = beginSessionOpen(getState);
  const { readUntil } = checkAccess();
  try {
    const bundle = await readBundle(id);
    if (!active()) return;
    // Isolate malformed or unsupported entries. Keep the remaining views
    // accessible if the last active one needs an unavailable assembly.
    const indices = bundle.entries.map((_, index) => index);
    if (bundle.selected > 0) indices.unshift(...indices.splice(bundle.selected, 1));
    for (const index of indices) {
      try {
        await openEntry(dispatch, getState, active, bundle, index);
      } catch {
        if (!active()) return;
        checkAccess();
        continue;
      }
      if (current !== bundle) return;
      const switched = index !== bundle.selected ? "The last view was unavailable. " : "";
      const others = indices.length > 1 ? " Switch views in the session panel." : "";
      dispatch(showNotice({
        level: "info",
        message: switched + "Opened a local copy. This site stops reading old links on " +
          readUntil + " (UTC). Save online to keep a new copy." + others,
      }));
      return;
    }
    throw new SessionError("No readable views in this bundle. Check that the genome is installed or import an exported JSON file.");
  } catch (error) {
    if (!active()) return;
    if (error instanceof SessionError) throw error;
    throw new SessionError("Could not load this legacy bundle. Check the ID or try again later. Your local sessions are unchanged.");
  }
}
