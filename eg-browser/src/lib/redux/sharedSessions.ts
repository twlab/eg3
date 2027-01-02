import isEqual from "lodash/isEqual";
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

// A full store can still be read and pruned. A write probe here would hide
// every saved session precisely when the user needs to make room.
function deviceStorage() {
  try {
    return self.localStorage;
  } catch {
    return undefined;
  }
}

const prefix = (key: string) => "eg3:session:" + encodeURIComponent(key) + ":";

function sessionKeys(storage: Storage, key: string) {
  const start = prefix(key);
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (name?.startsWith(start)) keys.push(name);
  }
  return keys;
}

export function removeSessionRecords(storage: Storage, key: string) {
  for (const name of sessionKeys(storage, key)) storage.removeItem(name);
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

function historyOf(root: Root) {
  if (!root.browser) return { past: [], present: {}, future: [] };
  const history = JSON.parse(root.browser);
  // Before migration 1 the browser slice held the library directly.
  return history.present ? history : { past: [], present: history, future: [] };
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
  // The quota pruner relies on oldest first. Storage key order isn't stable.
  const ids = Array.from(rows.keys()).sort((a, b) => rows.get(a)!.createdAt - rows.get(b)!.createdAt);
  return { currentSession, sessions: { ids, entities: Object.fromEntries(rows) } };
}

function editedSession(before: BrowserSession, local: BrowserSession, saved: BrowserSession) {
  // Switching sessions bumps updatedAt, and Undo can move it backwards.
  // A rename is independent of the view. Keep tracks, locus, region sets and
  // graph together so two edits cannot produce an inconsistent comparison.
  const { title, updatedAt, ...view } = local;
  const { title: oldTitle, updatedAt: _time, ...oldView } = before;
  const renamed = title !== oldTitle;
  if (isEqual(oldView, view)) return renamed ? { ...saved, title, updatedAt } : saved;
  return renamed ? local : { ...local, title: saved.title };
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

// One adapter per store. The baseline is what THIS tab successfully saved,
// never the merged library: an unseen session is not a deletion on the next save.
// Run all storage operations synchronously, including during pagehide.
export function sharedSessionStorage() {
  const storage = deviceStorage();
  let previous: Root = {};
  const before: Rows = new Map();
  let staged: Entities = {};
  return {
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
      for (const name of sessionKeys(storage, key)) {
        const session = parseRecord(storage.getItem(name), name.slice(start.length));
        if (session) rows.set(session.id, session);
      }
      if (!raw && !rows.size) return null;
      history.present = library(rows, history.present.currentSession);
      return JSON.stringify({ ...previous, browser: JSON.stringify(history) });
    },
    // Initialize only from successfully rehydrated rows. A read error must
    // never look like an explicit deletion of every previously saved session.
    hydrated(entities: Entities) {
      for (const [id, session] of Object.entries(entities)) before.set(id, session);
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
        const latest = parseRecord(storage.getItem(start + id), id) ?? legacy.get(id);
        // An old tab must not recreate a deleted session or edit a replacement.
        if (prior && (!latest || sessionKey(latest) !== sessionKey(prior))) continue;
        const next = prior && latest ? editedSession(prior, session, latest) : session;
        if (next !== latest) storage.setItem(start + id, JSON.stringify(next));
        // Commit separately: if the next record exceeds quota, this one can
        // still be removed or edited on the next attempt.
        before.set(id, session);
        if (next !== latest && legacy.delete(id)) compact = true;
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
