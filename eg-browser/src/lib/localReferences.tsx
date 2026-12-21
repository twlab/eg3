import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LocalFasta } from "./localFasta";
import { useAppSelector } from "./redux/hooks";
import type { BrowserSession } from "./redux/slices/browserSlice";

export const MAX_INDEX_BYTES = 32 * 1024 * 1024;

export function fastaPair(files: FileList) {
  if (files.length !== 2) return;
  const [a, b] = Array.from(files);
  const index = /\.fai$/i;
  if (index.test(a.name) === index.test(b.name)) return;
  return index.test(a.name) ? { index: a, fasta: b } : { index: b, fasta: a };
}

type Binding = { genomeId: string; createdAt: number; source: LocalFasta; revision: number };
type References = {
  entries: Map<string, Binding>;
  setReference: (session: BrowserSession, source?: LocalFasta) => void;
};

const Context = createContext<References | null>(null);

// File access belongs to this browser instance and one session. Nothing in the
// genome definition, Redux history or saved project can re-open a local file.
export function LocalReferenceProvider({ children }: { children: ReactNode }) {
  const ids = useAppSelector(state => state.browser.present.sessions.ids);
  const [entries, setEntries] = useState(() => new Map<string, Binding>());

  useEffect(() => {
    setEntries(previous => {
      if (!previous.size) return previous;
      const active = new Set(ids);
      if ([...previous.keys()].every(id => active.has(id))) return previous;
      return new Map([...previous].filter(([id]) => active.has(id)));
    });
  }, [ids]);

  const setReference = useCallback(({ id, genomeId, createdAt }: BrowserSession, source?: LocalFasta) => {
    setEntries(previous => {
      const next = new Map(previous);
      if (source) next.set(id, { genomeId, createdAt, source, revision: (previous.get(id)?.revision ?? 0) + 1 });
      else next.delete(id);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ entries, setReference }), [entries, setReference]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLocalReference(session?: BrowserSession | null) {
  const { entries, setReference } = useContext(Context)!;
  const binding = session?.customGenome && entries.get(session.id);
  return {
    setReference,
    reference: binding && binding.genomeId === session.genomeId && binding.createdAt === session.createdAt
      ? binding : undefined,
  };
}
