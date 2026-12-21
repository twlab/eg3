import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { connectSavedFasta, type FastaReader } from "./fastaReader";
import { useAppSelector } from "./redux/hooks";
import type { PublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { samePublicFasta, savedPublicFasta } from "./savedPublicFasta";
import { matchesCustomGenome } from "./sessionOpen";
import { selectCustomGenomeById } from "./redux/slices/genomeHubSlice";
import { selectCurrentSession, type BrowserSession } from "./redux/slices/browserSlice";

export function fastaFiles(files: FileList) {
  const entries = Array.from(files);
  const indexes = entries.filter(file => /\.fai$/i.test(file.name));
  const blocks = entries.filter(file => /\.gzi$/i.test(file.name));
  const data = entries.filter(file => !/\.(fai|gzi)$/i.test(file.name));
  if (indexes.length > 1 || blocks.length > 1 || data.length !== 1) return;
  return { fasta: data[0], index: indexes[0] as File | undefined, gzi: blocks[0] as File | undefined };
}

type Identity = Pick<BrowserSession, "id" | "genomeId" | "createdAt">;
type Binding = {
  genomeId: string;
  createdAt: number;
  revision: number;
  source?: FastaReader;
  saved?: PublicFasta;
  error?: string;
};
type References = {
  entries: Map<string, Binding>;
  setReference: (session: Identity, source?: FastaReader, saved?: PublicFasta, error?: string) => void;
  reconnect: (session: Identity) => void;
  connecting?: string;
};

const Context = createContext<References | null>(null);

function matchingBinding(session: BrowserSession | null | undefined, entries: Map<string, Binding>) {
  const entry = session?.customGenome && entries.get(session.id);
  if (entry && entry.genomeId === session.genomeId && entry.createdAt === session.createdAt) return entry;
}

// File handles and temporary URLs belong to this tab. Only an opted-in
// reference on a matching, locally installed assembly can be reopened.
export function LocalReferenceProvider({ children }: { children: ReactNode }) {
  const ids = useAppSelector(state => state.browser.present.sessions.ids);
  const session = useAppSelector(selectCurrentSession);
  const genome = useAppSelector(state => session?.customGenome
    ? selectCustomGenomeById(state, session.genomeId) : undefined);
  const saved = useMemo(() => {
    const link = savedPublicFasta(genome?.publicFasta);
    return link && genome && matchesCustomGenome(genome, session?.chromosomes) ? link : undefined;
  }, [genome, session?.chromosomes]);
  const [entries, setEntries] = useState(() => new Map<string, Binding>());
  const previousEntries = useRef(entries);

  useEffect(() => {
    for (const [id, binding] of previousEntries.current) {
      if (entries.get(id) !== binding) binding.source?.dispose();
    }
    previousEntries.current = entries;
  }, [entries]);
  useEffect(() => () => {
    previousEntries.current.forEach(binding => binding.source?.dispose());
  }, []);

  useEffect(() => {
    setEntries(previous => {
      if (!previous.size) return previous;
      const active = new Set(ids);
      if ([...previous.keys()].every(id => active.has(id))) return previous;
      return new Map([...previous].filter(([id]) => active.has(id)));
    });
  }, [ids]);

  const setReference = useCallback(({ id, genomeId, createdAt }: Identity, source?: FastaReader, saved?: PublicFasta, error?: string) => {
    setEntries(previous => {
      const next = new Map(previous);
      // Keep a detached entry so automatic reconnect respects Detach until reload.
      next.set(id, { genomeId, createdAt, source, saved, error,
        revision: (previous.get(id)?.revision ?? 0) + 1 });
      return next;
    });
  }, []);
  const reconnect = useCallback(({ id }: Identity) => {
    setEntries(previous => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }, []);

  const active = matchingBinding(session, entries);
  const changed = !!active?.saved && !samePublicFasta(active.saved, saved);
  const connecting = saved && !active ? session?.id : undefined;
  const createdAt = session?.createdAt;
  useEffect(() => {
    if (changed && session) reconnect(session);
  }, [changed, session, reconnect]);

  useEffect(() => {
    if (!connecting || !genome || !saved || createdAt == null) return;
    const target = { id: connecting, genomeId: genome.id, createdAt };
    let current = true;
    let attached = false;
    let connection: ReturnType<typeof connectSavedFasta>;
    try {
      connection = connectSavedFasta(saved, genome.chromosomes);
    } catch {
      setReference(target, undefined, saved, "Could not start the FASTA reader.");
      return;
    }
    connection.ready.then(source => {
      if (current) {
        attached = true;
        setReference(target, source, saved);
      } else source.dispose();
    }, () => {
      connection.cancel();
      if (current) setReference(target, undefined, saved, "Could not reconnect the saved FASTA.");
    });
    return () => {
      current = false;
      // A successful reader is now owned by its binding.
      if (!attached) connection.cancel();
    };
  }, [connecting, genome, saved, createdAt, setReference]);

  const value = useMemo(() => ({ entries, setReference, reconnect, connecting }), [entries, setReference, reconnect, connecting]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLocalReference(session?: BrowserSession | null) {
  const { entries, setReference, reconnect, connecting } = useContext(Context)!;
  const binding = matchingBinding(session, entries);
  return {
    setReference, reconnect,
    connecting: !!session && session.id === connecting,
    connectionError: binding?.error,
    reference: binding?.source ? { ...binding, source: binding.source } : undefined,
  };
}
