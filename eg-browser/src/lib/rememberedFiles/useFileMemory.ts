import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../redux/createStore";
import { restoreLocalFiles, type BrowserSession } from "../redux/slices/browserSlice";
import { selectCustomGenomeById, selectCustomGenomesLoadStatus } from "../redux/slices/genomeHubSlice";
import { useAppSelector } from "../redux/hooks";
import { selectCurrentSession } from "../sessionPosition";
import { matchesCustomGenome } from "../sessionOpen";
import { connectSavedFasta, type FastaReader } from "../fastaReader";
import { authorize, forgetGroup, forgetGroups, PermissionNeeded, readGroups, resolveFiles, writeGroups, type StoredGroup } from "./storage";
import { missingGroups, missingById, sessionKey, type FileGroup } from "./tracks";

import { DNA } from "./copies";
export { DNA };
type Issue = { key: string; message: string; handle?: FileSystemFileHandle };
type Snapshot = { key: string; groups: StoredGroup[]; tracks: FileGroup[]; issues: Issue[]; error?: string };
const empty: Snapshot = { key: "", groups: [], tracks: [], issues: [] };

// Closing or refreshing a tab can interrupt an asynchronous IndexedDB
// delete. Remember only the exact key to retry, never a file, handle or URL.
// Separate markers let different tabs finish cleanup independently.
const cleanupPrefix = "eg3:forgetFiles:";

function interruptedDeletes() {
  try {
    return Object.keys(localStorage)
      .filter(key => key.startsWith(cleanupPrefix))
      .map(key => key.slice(cleanupPrefix.length));
  } catch {
    return [];
  }
}

async function removeFiles(keys: string[]) {
  try {
    for (const key of keys) localStorage.setItem(cleanupPrefix + key, "1");
  } catch {
    // A full or blocked localStorage must not prevent the IndexedDB delete.
  }
  await forgetGroups(keys);
  try {
    for (const key of keys) localStorage.removeItem(cleanupPrefix + key);
  } catch {
    // Deleting an already absent key on the next visit is harmless.
  }
}

// The local session list is shared across tabs. Delete only sessions actually
// removed by this store, never other tabs' records found in the database.
function useCleanup(enabled: boolean) {
  const store = useStore<RootState>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let previous = store.getState().browser.present.sessions;
    const cleanup = (keys: string[]) => {
      if (keys.length) void removeFiles(keys).catch(() => {
        setError("Could not remove remembered files. Check this site's storage settings.");
      });
    };
    const retry = interruptedDeletes();
    if (retry.length) {
      const live = new Set(previous.ids.map(id => sessionKey(previous.entities[id]!)));
      cleanup(retry.filter(key => !live.has(key)));
    }
    return store.subscribe(() => {
      const next = store.getState().browser.present.sessions;
      if (previous.ids === next.ids) return;
      const removed = previous.ids.filter(id => !next.entities[id]).map(id => sessionKey(previous.entities[id]!));
      previous = next;
      cleanup(removed);
    });
  }, [enabled, store]);
  return error;
}

export function useFileMemory(
  enabled: boolean,
  session: BrowserSession | null | undefined,
  hasBinding: boolean,
  attach: (target: BrowserSession, source: FastaReader) => void,
) {
  const store = useStore<RootState>();
  const cleanupError = useCleanup(enabled);
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState("");
  const binding = useRef(hasBinding);
  useLayoutEffect(() => { binding.current = hasBinding; }, [hasBinding]);

  const key = enabled && session ? sessionKey(session) : "";
  const custom = !!session?.customGenome;
  const rows = session?.tracks;
  const missing = useMemo(() => missingById({ tracks: enabled && rows ? rows : [] }), [enabled, rows]);
  const status = useAppSelector(selectCustomGenomesLoadStatus);
  const waiting = custom && (status === "idle" || status === "loading");
  const current = snapshot.key === key ? snapshot : empty;
  // Also read sessions whose last local row was removed so its saved files
  // can still be forgotten. Ordinary genomes render while the read runs.
  const loading = !!key && current.key !== key;
  const hasDNA = current.groups.some(g => g.key === DNA);

  useEffect(() => {
    setWriteError("");
    setBusy(false);
    if (!key) {
      setSnapshot(empty);
      return;
    }
    if (waiting) return;
    let stopped = false;
    let connection: ReturnType<typeof connectSavedFasta> | undefined;
    const target = selectCurrentSession(store.getState());
    if (!target || sessionKey(target) !== key) return;
    const active = () => {
      const selected = selectCurrentSession(store.getState());
      return !stopped && selected && sessionKey(selected) === key;
    };
    async function load(target: BrowserSession) {
      const groups = await readGroups(key);
      if (!active()) return;
      const genome = selectCustomGenomeById(store.getState(), target.genomeId);
      const matches = !target.customGenome || (genome && matchesCustomGenome(genome, target.chromosomes));
      const missing = missingGroups(target);
      const tracks: FileGroup[] = [];
      const issues: Issue[] = [];
      for (const group of groups) {
        const dna = group.key === DNA;
        if (dna ? binding.current : !missing.has(group.key)) continue;
        try {
          if (!matches) throw new Error("This assembly has changed. Check its chromosomes before reopening files.");
          const files = await resolveFiles(group);
          if (!active()) return;
          if (!dna) {
            if (!missing.get(group.key)?.(files)) throw new Error("Choose the matching files again.");
            tracks.push({ key: group.key, files });
            continue;
          }
          if (!target.customGenome || !genome || binding.current) continue;
          const [fasta, index, gzi] = files;
          connection = connectSavedFasta({ fasta, index, gzi }, genome.chromosomes);
          const source = await connection.ready;
          if (!active() || binding.current) source.dispose();
          else attach(target, source);
          connection = undefined;
        } catch (e) {
          if (!active()) return;
          connection?.cancel();
          connection = undefined;
          issues.push({ key: group.key, message: "Could not restore " + group.label + ". " +
            (e instanceof Error ? e.message : "Choose the files again."),
            handle: e instanceof PermissionNeeded ? e.handle : undefined });
        }
      }
      if (active()) setSnapshot({ key, groups, tracks, issues });
    }
    void load(target).catch(() => {
      if (active()) setSnapshot({ ...empty, key, error: "Cannot access remembered files. Check this site's storage settings." });
    });
    return () => { stopped = true; connection?.cancel(); };
  }, [key, attempt, waiting, store, attach]);

  // Reattach only still-missing rows, including ones restored from the
  // session's undo history. Files are otherwise ordinary active track files.
  const pending = missing.byId.size > 0 && current.tracks.some(group => missing.byKey.has(group.key));
  useLayoutEffect(() => {
    if (pending) store.dispatch(restoreLocalFiles({ sessionKey: key, groups: current.tracks }));
  }, [store, pending, current.tracks, key]);

  async function save(groups: StoredGroup[]) {
    if (!key || busy || current.error) return false;
    setWriteError("");
    setBusy(true);
    try {
      await writeGroups(key, groups);
      const saved = groups.length ? await readGroups(key) : [];
      const selected = selectCurrentSession(store.getState());
      if (!selected || sessionKey(selected) !== key) {
        const sessions = store.getState().browser.present.sessions;
        if (!sessions.ids.some(id => sessionKey(sessions.entities[id]!) === key)) await forgetGroups([key]);
        return false;
      }
      const unchanged = new Set(current.groups.filter(g => groups.includes(g)).map(g => g.key));
      setSnapshot({ key, groups: saved, tracks: current.tracks,
        issues: current.issues.filter(i => unchanged.has(i.key)) });
      return saved;
    } catch (e) {
      setWriteError(e instanceof Error ? e.message : "Could not remember these files.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  // A manual selection is for this open view only. Never silently persist a
  // replacement or reconnect an old saved file on the next refresh.
  async function reattach(group: FileGroup) {
    const target = selectCurrentSession(store.getState());
    if (!target || sessionKey(target) !== key || !missingGroups(target).get(group.key)?.(group.files)) {
      throw new Error("The track changed. Choose its files again.");
    }
    if (current.groups.some(item => item.key === group.key)) {
      setBusy(true);
      try {
        await forgetGroup(key, group.key);
      } finally {
        setBusy(false);
      }
    }
    setSnapshot(previous => previous.key !== key ? previous : {
      ...previous, groups: previous.groups.filter(item => item.key !== group.key),
      tracks: [...previous.tracks.filter(item => item.key !== group.key), group],
      issues: previous.issues.filter(issue => issue.key !== group.key),
    });
  }

  async function retry(issue?: Issue) {
    setWriteError("");
    setBusy(true);
    try {
      if (issue?.handle) await authorize(issue.handle);
      const selected = selectCurrentSession(store.getState());
      if (!selected || sessionKey(selected) !== key) return;
      setSnapshot(empty);
      setAttempt(n => n + 1);
    } catch (e) {
      setWriteError(e instanceof Error ? e.message : "Could not reconnect the file.");
    } finally {
      setBusy(false);
    }
  }

  const restoring = pending || (loading && (custom || missing.byId.size > 0));
  return { enabled, key, loading, restoring, missing: missing.byId, groups: current.groups, issues: current.issues,
    hasDNA, save, retry, reattach, busy, lookupError: current.error, error: writeError || current.error || cleanupError };
}

export const FileMemoryContext = createContext<ReturnType<typeof useFileMemory> | null>(null);
export const useRememberedFiles = () => useContext(FileMemoryContext)!;
