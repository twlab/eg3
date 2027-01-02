import { generateUUID } from "wuepgg3-track";
import { sessionPosition } from "../sessionPosition";
import { sessionWriter } from "./sessionWriter";
import { importRegionSets } from "./regionSets";
import isEqual from "lodash/isEqual";
import omit from "lodash/omit";
import { sessionKey } from "../rememberedFiles/tracks";
import type { BrowserSession } from "./slices/browserSlice";
import { settingsSlice } from "./slices/settingsSlice";
import { searchSlice } from "./slices/searchSlice";
import { tabPanelSlice } from "./slices/tabPanelSlice";

// redux-persist encodes each slice separately inside one JSON object. Keep the
// usual root for preferences. Each session has an independent key so two
// simultaneous pagehide writes can't replace one another's views.
type Root = Record<string, string>;
type Rows = Map<string, BrowserSession>;
type Entities = Record<string, BrowserSession>;

// A full store can still be read and edited. A write probe here would hide
// every saved session precisely when the user needs to make room.
function deviceStorage() {
  try {
    return self.localStorage;
  } catch {
    return undefined;
  }
}

const prefix = (key: string) => "eg3:session:" + encodeURIComponent(key) + ":";

const labelPrefix = (key: string) => "eg3:sessionLabel:" + encodeURIComponent(key) + ":";

function sessionKeys(storage: Storage, start: string) {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (name?.startsWith(start)) keys.push(name);
  }
  return keys;
}

export function removeSessionRecords(storage: Storage, key: string) {
  for (const start of [prefix(key), labelPrefix(key)]) {
    for (const name of sessionKeys(storage, start)) storage.removeItem(name);
  }
}

function parseRecord(value: string | null, id: string) {
  if (!value) return;
  try {
    const row = JSON.parse(value);
    if (row?.id === id && typeof row.genomeId === "string" && Array.isArray(row.tracks)) {
      return row as BrowserSession;
    }
  } catch {
    // An unreadable entry must not prevent the other sessions from opening.
  }
}

// The list can rename even an inactive session, whose view may be in
// the middle of a save in another tab. Never rewrite its tracks to rename it.
function withLabel(storage: Storage, key: string, session: BrowserSession) {
  const raw = storage.getItem(labelPrefix(key) + session.id);
  if (raw) {
    try {
      const label = JSON.parse(raw);
      if (label.key === sessionKey(session) && typeof label.title === "string" &&
          (label.bundleId === null || typeof label.bundleId === "string") &&
          Number.isFinite(label.updatedAt)) {
        return {
          ...session, title: label.title, bundleId: label.bundleId,
          updatedAt: Math.max(label.updatedAt, session.updatedAt),
        };
      }
    } catch {
      // An unreadable label must not hide the underlying session.
    }
  }
  return session;
}

function historyOf(root: Root) {
  if (!root.browser) return { past: [], present: {}, future: [] };
  const history = JSON.parse(root.browser);
  // Before migration 1 the browser slice held the library directly.
  return history.present ? history : { past: [], present: history, future: [] };
}

// Other tabs can still edit a session during the deletion grace period.
export function updatedSessionId(event: StorageEvent, storeId: string) {
  if (event.storageArea !== deviceStorage() || !event.newValue) return;
  const root = "persist:" + storeId;
  for (const start of [prefix(root), labelPrefix(root)]) {
    if (event.key?.startsWith(start)) return event.key.slice(start.length);
  }
}

// A session removed in another tab can still be downloaded from this tab.
// Moving an older record out of the root is not a deletion.
export function removedActiveSession(event: StorageEvent, storeId: string, id: string) {
  if (event.storageArea !== deviceStorage()) return false;
  const root = "persist:" + storeId;
  const key = prefix(root) + id;
  if (event.key === null || event.key === key) return event.newValue === null;
  if (event.key !== root || !event.oldValue || event.storageArea?.getItem(key)) return false;
  const contains = (value: string | null) =>
    Boolean(value && historyOf(JSON.parse(value)).present.sessions?.entities?.[id]);
  return contains(event.oldValue) && !contains(event.newValue);
}

function library(rows: Rows, currentSession: string | null = null) {
  // Match the session adapter’s creation order. Storage key order isn't stable.
  const ids = Array.from(rows.keys()).sort((a, b) => rows.get(a)!.createdAt - rows.get(b)!.createdAt);
  return { currentSession, sessions: { ids, entities: Object.fromEntries(rows) } };
}

// Compare what a reopened view would show. A new viewport size, a track
// menu selection or a position echoed by the renderer is not a second edit.
function viewOf(session: BrowserSession) {
  const view = {
    ...omit(session, [
      "title", "updatedAt", "width", "height", "bundleId", "viewRegion",
      "userViewRegion", "overrideViewRegion",
    ]),
    position: sessionPosition(session),
    tracks: session.tracks.map(track => omit(track, ["isSelected", "changeConfigInitial"])),
  };
  // Compare live objects (including File and undefined properties) in
  // their persisted form. Object property order is immaterial.
  return JSON.parse(JSON.stringify(view));
}

function editedSession(
  before: BrowserSession,
  local: BrowserSession,
  saved: BrowserSession,
  waiting: boolean,
) {
  // Single writer on the original baseline. Avoid normalizing all the
  // tracks three times on the ordinary pan/zoom path.
  if (!waiting && isEqual(before, saved)) {
    return isEqual(omit(local, "updatedAt"), omit(before, "updatedAt")) ? saved : local;
  }
  // Renames are independent. Keep tracks, locus, region sets and graph
  // together, even when both tabs happen to have the same updatedAt.
  const title = local.title === before.title ? saved.title : local.title;
  const bundleId = local.bundleId === before.bundleId ? saved.bundleId : local.bundleId;
  const previous = viewOf(before);
  const current = viewOf(local);
  const latest = viewOf(saved);
  if (isEqual(previous, current) || isEqual(current, latest)) {
    return title === saved.title && bundleId === saved.bundleId
      ? saved : { ...saved, title, bundleId, updatedAt: local.updatedAt };
  }
  if (!waiting && isEqual(previous, latest)) return { ...local, title, bundleId };
  const now = Date.now();
  return {
    ...local,
    title: (title?.trim() || local.genomeId) + " (copy)",
    id: generateUUID(),
    createdAt: now,
    updatedAt: now,
    bundleId: null,
  };
}

function preferences(before: Root, local: Root, saved: Root) {
  // A fresh tab can start with defaults while another is choosing consent or
  // configuring the browser. Only apply preferences changed in this tab.
  const defaults = settingsSlice.getInitialState();
  const oldSettings = before.settings ? JSON.parse(before.settings) : defaults;
  const newSettings = JSON.parse(local.settings);
  const settings = saved.settings ? JSON.parse(saved.settings) : { ...defaults };
  for (const [key, next] of Object.entries(newSettings)) {
    if (!isEqual(oldSettings[key], next)) settings[key] = next;
  }
  delete settings.classicLayout; // Migration 2 also applies after merging older preferences.
  const root: Root = { ...local, settings: JSON.stringify(settings) };
  for (const slice of [searchSlice, tabPanelSlice]) {
    const key = slice.name;
    if (saved[key] && local[key] === (before[key] ?? JSON.stringify(slice.getInitialState()))) {
      root[key] = saved[key];
    }
  }
  return root;
}

// The same device library can be open in several stores with different
// baselines. Redux passes the store's getState function to each thunk.
type ReadState = () => unknown;
const deletionChecks = new WeakMap<ReadState, (rows: BrowserSession[]) => BrowserSession[]>();

export function unchangedForDeletion(getState: ReadState, rows: BrowserSession[]) {
  return deletionChecks.get(getState)?.(rows) ?? rows;
}

// One adapter per store. The baseline is what THIS tab successfully saved,
// never the merged library: an unseen session is not a deletion on the next save.
// Run all storage operations synchronously, including during pagehide.
export function sharedSessionStorage(
  storeId: string,
  onCopy: (original: BrowserSession, copy: BrowserSession) => void,
) {
  const writer = sessionWriter(storeId);
  const storage = deviceStorage();
  let previous: Root = {};
  const before: Rows = new Map();
  let staged: Entities = {};
  return {
    follow: writer.follow,
    // A storage event may have arrived before selection, or may still be
    // queued when the page closes. Check the actual records at both points.
    watchDeletions(getState: ReadState) {
      if (!storage) return;
      const key = "persist:" + storeId;
      deletionChecks.set(getState, rows => {
        let legacy: Entities | undefined;
        let migrate = false;
        return rows.filter(row => {
          try {
            const prior = before.get(row.id);
            const raw = storage.getItem(prefix(key) + row.id);
            let saved = parseRecord(raw, row.id);
            if (raw === null) {
              if (!legacy) {
                const root = JSON.parse(storage.getItem(key) || "{}");
                legacy = historyOf(root).present.sessions?.entities ?? {};
                migrate = !root._persist || JSON.parse(root._persist).version < 3;
              }
              saved = legacy?.[row.id];
              // Redux may already have applied migration 3 before its first flush.
              if (migrate && saved?.regionSets?.length) {
                saved = { ...saved, ...importRegionSets(saved.regionSets, saved.selectedRegionSet) };
              }
            }
            // A new session may never have fit in storage.
            if (!prior) return raw === null && !saved && !storage.getItem(labelPrefix(key) + row.id);
            if (!saved || sessionKey(row) !== sessionKey(prior)) return false;
            const latest = withLabel(storage, key, saved);
            return latest.title === prior.title && latest.bundleId === prior.bundleId &&
              isEqual(viewOf(prior), viewOf(latest));
          } catch {
            // If a record cannot be verified, keep it and its local files.
            return false;
          }
        });
      });
    },
    // Redux keeps unchanged entities referentially stable. Stage references,
    // not a JSON copy of every track in every session on each pan.
    stage(entities: Entities) {
      staged = entities;
    },
    async getItem(key: string) {
      if (!storage) return null;
      const raw = storage.getItem(key);
      previous = JSON.parse(raw || "{}");
      const history = historyOf(previous);
      const rows: Rows = new Map(Object.entries(history.present.sessions?.entities ?? {}));
      const start = prefix(key);
      for (const name of sessionKeys(storage, start)) {
        const session = parseRecord(storage.getItem(name), name.slice(start.length));
        if (session) rows.set(session.id, session);
      }
      for (const [id, row] of rows) rows.set(id, withLabel(storage, key, row));
      if (!raw && !rows.size) return null;
      history.present = library(rows, history.present.currentSession);
      return JSON.stringify({ ...previous, browser: JSON.stringify(history) });
    },
    // Initialize only from successfully rehydrated rows. A read error must
    // never look like an explicit deletion of every previously saved session.
    hydrated(entities: Entities) {
      for (const [id, session] of Object.entries(entities)) before.set(id, session);
    },
    // ZIP restores are insert-only. Write the fresh keys synchronously before
    // publishing any rows to Redux. Never roll back the shared preferences or
    // an existing session, which may have changed in another tab.
    restore(rows: BrowserSession[]) {
      if (!storage) throw new Error("Allow storage for this site to restore sessions.");
      const key = "persist:" + storeId;
      const root = JSON.parse(storage.getItem(key) || "{}");
      const legacy = historyOf(root).present.sessions?.entities ?? {};
      const inserted = new Map<string, string>();
      try {
        for (const row of rows) {
          const id = row.id;
          const name = prefix(key) + id;
          if (!id || id in staged || before.has(id) || id in legacy || inserted.has(name) ||
              storage.getItem(name) !== null || storage.getItem(labelPrefix(key) + id) !== null) {
            throw new Error("A session ID is already in use. Reopen the backup and try again.");
          }
          const value = JSON.stringify(row);
          storage.setItem(name, value);
          inserted.set(name, value);
        }
      } catch (error) {
        for (const [name, value] of inserted) {
          if (storage.getItem(name) === value) storage.removeItem(name);
        }
        throw error;
      }
      for (const row of rows) before.set(row.id, row);
    },
    async setItem(key: string, value: string) {
      if (!storage) return;
      const start = prefix(key);
      const local: Root = JSON.parse(value);
      const raw = storage.getItem(key);
      const saved: Root = JSON.parse(raw || "{}");
      const legacy: Rows = new Map(Object.entries(historyOf(saved).present.sessions?.entities ?? {}));
      const root = preferences(previous, local, saved);
      const deleted = new Set(Array.from(before.keys()).filter(id => !staged[id]));

      // Retain untouched v65.1 rows in the root. A successful edit writes its
      // own key first. If interrupted before compaction, that key wins on read.
      const remove = (id: string) => {
        storage.removeItem(labelPrefix(key) + id);
        storage.removeItem(start + id);
        before.delete(id);
      };
      // Make room before writing preferences, but remove any legacy copy
      // first so even an interrupted delete cannot bring that session back.
      for (const id of deleted) {
        if (!legacy.has(id)) remove(id);
      }
      for (const id of legacy.keys()) {
        if (deleted.has(id) || parseRecord(storage.getItem(start + id), id)) {
          legacy.delete(id);
        } else if (saved._persist !== local._persist && before.has(id)) {
          legacy.set(id, before.get(id)!); // Preserve earlier schema migrations.
        }
      }
      const metadata = () => JSON.stringify({
        ...root, browser: JSON.stringify({ past: [], present: library(legacy), future: [] }),
      });
      const written = metadata();
      if (written !== raw) storage.setItem(key, written);
      previous = local;
      for (const id of deleted) {
        if (before.has(id)) remove(id);
      }

      let compact = false;
      for (const [id, session] of Object.entries(staged)) {
        const prior = before.get(id);
        if (prior === session) continue;
        const stored = parseRecord(storage.getItem(start + id), id) ?? legacy.get(id);
        const latest = stored && withLabel(storage, key, stored);
        // An old tab must not recreate a deleted session or edit a replacement.
        if (prior && (!latest || sessionKey(latest) !== sessionKey(prior))) continue;
        const next = prior && latest
          ? editedSession(prior, session, latest, writer.waiting(id))
          : session;
        if (next === latest) {
          before.set(id, session);
          continue;
        }
        if (latest && next.id === id && (latest.title !== next.title || latest.bundleId !== next.bundleId)) {
          const labelKey = labelPrefix(key) + id;
          const labelOnly = isEqual(viewOf(latest), viewOf(next));
          // Still migrate a legacy row on its first edit by the owner.
          const separate = labelOnly && (!legacy.has(id) || writer.waiting(id));
          if (separate || latest !== stored) {
            const { title, bundleId, updatedAt } = next;
            storage.setItem(labelKey, JSON.stringify({ key: sessionKey(next), title, bundleId, updatedAt }));
          }
          if (separate) {
            before.set(id, session);
            continue;
          }
        }
        storage.setItem(start + next.id, JSON.stringify(next));
        if (latest && next.id !== id) {
          // Never change the active ID or acknowledge the edit until the
          // copy fits. A quota failure leaves the original and baseline intact.
          before.set(id, session);
          onCopy(latest, next);
          continue;
        }
        // Commit separately: if the next record exceeds quota, this one can
        // still be removed or edited on the next attempt.
        before.set(id, session);
        if (legacy.delete(id)) compact = true;
      }
      if (compact && storage.getItem(key) === written) storage.setItem(key, metadata());
    },
    async removeItem(key: string) {
      if (storage) {
        removeSessionRecords(storage, key);
        storage.removeItem(key);
      }
      previous = {};
      before.clear();
      staged = {};
    },
  };
}
