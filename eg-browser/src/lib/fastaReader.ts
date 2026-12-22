import { useEffect, useRef, useState } from "react";
import type { SequenceSource } from "wuepgg3-track";
import { SequenceData } from "wuepgg3-track/src/models/SequenceData";
import type { Chromosomes, LocalFastaFiles, ReferenceInput } from "./fastaBytes";
import type { AssemblyInput, ParsedAssembly, Request } from "./fasta.worker";
import { copyOnly } from "./rememberedFiles/storage";
import FastaWorker from "./fasta.worker?worker";

export type IndexProgress = { bytes: number; total: number };

export interface FastaReader extends SequenceSource {
  readonly filename: string;
  readonly remote: boolean;
  generatedIndex?: File;
  dispose(): void;
}

// Associate local files only with their live reader, outside the serializable
// session, genome definition and track model. Remote URLs never enter this map.
const localFiles = new WeakMap<FastaReader, LocalFastaFiles>();

export function projectFasta(source?: FastaReader) {
  return source && localFiles.get(source);
}

// One worker owns the index, byte cache and any outstanding reads for a
// reference. Files are structured-cloned as handles, never read in full.
class ReferenceJob {
  private worker = new FastaWorker();
  private nextId = 0;
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  private stopped = false;

  constructor(progress?: (value: IndexProgress) => void) {
    this.worker.onmessage = ({ data }) => {
      const callback = this.pending.get(data.id);
      if (!callback) return;
      if (data.progress) return progress?.(data.progress);
      this.pending.delete(data.id);
      if (data.error) callback.reject(new Error(data.error));
      else callback.resolve(data.result);
    };
    this.worker.onerror = () => this.stop("Could not run the FASTA reader. Try reconnecting the files.");
  }

  async run<T>(job: Request): Promise<T> {
    if (this.stopped) throw new Error("The reference was detached.");
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: result => resolve(result as T), reject });
      this.worker.postMessage({ id, job });
    });
  }

  stop(message = "Cancelled") {
    this.stopped = true;
    this.worker.terminate();
    this.pending.forEach(({ reject }) => reject(new Error(message)));
    this.pending.clear();
  }
}

function reader(job: ReferenceJob, input: ReferenceInput, generated?: File): FastaReader {
  const source: FastaReader = {
    filename: "url" in input ? "Remote FASTA" : input.fasta.name,
    remote: "url" in input,
    dispose() {
      localFiles.delete(this);
      job.stop();
    },
    async getData(region) {
      const intervals = region.getGenomeIntervals();
      const loci = intervals.map(({ chr, start, end }) => ({ chr, start, end }));
      const sequences = await job.run<string[]>({ type: "read", loci });
      return sequences.map((sequence, i) => new SequenceData(intervals[i], sequence));
    },
  };
  if (generated) source.generatedIndex = copyOnly(generated);
  if ("fasta" in input) {
    // The builder also accepts pasted index text.
    const index = typeof input.index === "string"
      ? copyOnly(new File([input.index], "reference.fa.fai"))
      : input.index ?? generated;
    if (index) localFiles.set(source, { fasta: input.fasta, index, gzi: input.gzi });
  }
  return source;
}

// An automatic reconnect belongs to the active assembly. Cancel a pending
// connection when the user changes sessions or chooses a different source.
export function connectSavedFasta(input: ReferenceInput, chromosomes: Chromosomes) {
  const job = new ReferenceJob();
  const ready = job.run({ type: "open", input, chromosomes }).then(() => reader(job, input));
  return { ready, cancel: () => job.stop() };
}

// Only a successful attachment hands the worker to the session. Replacing a
// pending operation or unmounting its panel cancels network and parsing work.
export function useFastaJob() {
  const active = useRef<ReferenceJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<IndexProgress>();
  useEffect(() => () => { active.current?.stop(); active.current = null; }, []);

  function cancel() {
    active.current?.stop();
    active.current = null;
    setProgress(undefined);
    setBusy(false);
  }

  async function run<T>(operation: (worker: ReferenceJob) => Promise<T>, retain = false) {
    active.current?.stop();
    setProgress(undefined);
    const worker = active.current = new ReferenceJob(setProgress);
    setBusy(true);
    try {
      const result = await operation(worker);
      if (active.current !== worker) return;
      if (!retain) worker.stop();
      return result;
    } catch (error) {
      worker.stop();
      if (active.current === worker) throw error;
    } finally {
      if (active.current === worker) {
        active.current = null;
        setProgress(undefined);
        setBusy(false);
      }
    }
  }

  return {
    busy, cancel, progress,
    parse: (input: AssemblyInput, detectFasta = false) =>
      run(worker => worker.run<ParsedAssembly>({ type: "parse", input, detectFasta })),
    open: (input: ReferenceInput, chromosomes: Chromosomes, indexText?: string) =>
      run(async worker => {
        const generated = await worker.run<File | undefined>({ type: "open", input, chromosomes, indexText });
        return reader(worker, input, generated);
      }, true),
  };
}
