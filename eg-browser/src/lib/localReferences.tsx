import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FastaReader } from "./fastaReader";
import { useAppSelector } from "./redux/hooks";
import type { BrowserSession } from "./redux/slices/browserSlice";

export function fastaFiles(files: FileList) {
  const entries = Array.from(files);
  const indexes = entries.filter(file => /\.fai$/i.test(file.name));
  const blocks = entries.filter(file => /\.gzi$/i.test(file.name));
  const data = entries.filter(file => !/\.(fai|gzi)$/i.test(file.name));
  if (indexes.length > 1 || blocks.length > 1 || data.length !== 1) return;
  return { fasta: data[0], index: indexes[0] as File | undefined, gzi: blocks[0] as File | undefined };
}

type Binding = { genomeId: string; createdAt: number; source: FastaReader; revision: number };
type References = {
  entries: Map<string, Binding>;
  setReference: (session: BrowserSession, source?: FastaReader) => void;
};

const Context = createContext<References | null>(null);

// File access belongs to this browser instance and one session. Nothing in the
// genome definition, Redux history or saved project can re-open a local file.
export function LocalReferenceProvider({ children }: { children: ReactNode }) {
  const ids = useAppSelector(state => state.browser.present.sessions.ids);
  const [entries, setEntries] = useState(() => new Map<string, Binding>());

  const previousEntries = useRef(entries);

  useEffect(() => {
    for (const [id, binding] of previousEntries.current) {
      if (entries.get(id) !== binding) binding.source.dispose();
    }
    previousEntries.current = entries;
  }, [entries]);
  useEffect(() => () => {
    previousEntries.current.forEach(binding => binding.source.dispose());
  }, []);

  useEffect(() => {
    setEntries(previous => {
      if (!previous.size) return previous;
      const active = new Set(ids);
      if ([...previous.keys()].every(id => active.has(id))) return previous;
      return new Map([...previous].filter(([id]) => active.has(id)));
    });
  }, [ids]);

  const setReference = useCallback(({ id, genomeId, createdAt }: BrowserSession, source?: FastaReader) => {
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
