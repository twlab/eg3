import { useCallback, useEffect, useRef, useState } from "react";

import {
  closeLocalDatabase,
  openLocalDatabase,
  openRemoteDatabase,
  warmLocalDatabases,
} from "wuepgg3-track";
import type { DatabaseSummary } from "wuepgg3-track";

/* ══════════════════════════════════════════════════════════════════════════
   The pangenome the home page has open.

   One way to open, whether the database is hosted on a server or a file
   picked from disk: only the opener differs. The file is read in the
   browser and queried by the gbz worker; nothing is uploaded.

   One database at a time: opening another, or starting over, closes the one
   before. A database that opens after the reader has moved on to another is
   closed and never shown.
   ══════════════════════════════════════════════════════════════════════════ */

export function usePangenomeDatabase() {
  const [summary, setSummary] = useState<DatabaseSummary | null>(null);
  /** What is being opened, by the name to show; null when nothing is. */
  const [opening, setOpening] = useState<string | null>(null);
  /** Why the last one did not open. */
  const [problem, setProblem] = useState<string | null>(null);
  const held = useRef<DatabaseSummary | null>(null);
  /* Counts the opens asked for, so a late answer knows it is late. */
  const turn = useRef(0);

  /* The worker and its SQLite made ready while the reader is still choosing,
     not at the moment a database is picked. */
  useEffect(() => warmLocalDatabases(), []);

  const openWith = useCallback(
    async (label: string, opener: () => Promise<DatabaseSummary>) => {
      const mine = ++turn.current;
      const before = held.current;
      held.current = null;
      setSummary(null);
      setProblem(null);
      setOpening(label);
      try {
        if (before) await closeLocalDatabase(before.id);
        const opened = await opener();
        if (mine !== turn.current) {
          void closeLocalDatabase(opened.id).catch(() => {});
          return;
        }
        if (!opened.reference) {
          await closeLocalDatabase(opened.id);
          throw new Error(
            `${opened.name} has no indexed path, so it cannot answer interval queries. Rebuild it with gbz2db so a reference path is indexed.`,
          );
        }
        held.current = opened;
        setSummary(opened);
      } catch (error) {
        if (mine !== turn.current) return;
        setProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (mine === turn.current) setOpening(null);
      }
    },
    [],
  );

  /** Opens a hosted database. False, with the problem said, when the
      address is not a URL. */
  const openUrl = useCallback(
    (address: string, label?: string) => {
      const trimmed = address.trim();
      try {
        new URL(trimmed);
      } catch {
        setProblem(`"${trimmed}" is not a URL.`);
        return false;
      }
      void openWith(label ?? trimmed, () => openRemoteDatabase(trimmed));
      return true;
    },
    [openWith],
  );

  const openFile = useCallback(
    (file: File) => void openWith(file.name, () => openLocalDatabase(file)),
    [openWith],
  );

  /** Closes what is open and forgets the rest: the page as it starts. */
  const close = useCallback(() => {
    turn.current++;
    const before = held.current;
    held.current = null;
    setSummary(null);
    setOpening(null);
    setProblem(null);
    if (before) void closeLocalDatabase(before.id).catch(() => {});
  }, []);

  return { summary, opening, problem, openUrl, openFile, close };
}
