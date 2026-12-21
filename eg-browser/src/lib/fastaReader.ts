import { useEffect, useRef, useState } from "react";
import type { SequenceSource } from "wuepgg3-track";
import { SequenceData } from "wuepgg3-track/src/models/SequenceData";
import type { Chromosomes, ReferenceInput } from "./fastaBytes";
import type { AssemblyInput, ParsedAssembly, Request } from "./fasta.worker";
import FastaWorker from "./fasta.worker?worker";

export interface FastaReader extends SequenceSource {
  readonly filename: string;
  readonly remote: boolean;
  dispose(): void;
}

// One worker owns the index, byte cache and any outstanding reads for a
// reference. Files are structured-cloned as handles, never read in full.
class ReferenceJob {
  private worker = new FastaWorker();
  private nextId = 0;
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  private stopped = false;

  constructor() {
    this.worker.onmessage = ({ data }) => {
      const callback = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error) callback?.reject(new Error(data.error));
      else callback?.resolve(data.result);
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

function reader(job: ReferenceJob, input: ReferenceInput): FastaReader {
  return {
    // The active reader never exposes a private URL or file handle.
    filename: "url" in input ? "Remote FASTA" : input.fasta.name,
    remote: "url" in input,
    dispose: () => job.stop(),
    async getData(region) {
      const intervals = region.getGenomeIntervals();
      const loci = intervals.map(({ chr, start, end }) => ({ chr, start, end }));
      const sequences = await job.run<string[]>({ type: "read", loci });
      return sequences.map((sequence, i) => new SequenceData(intervals[i], sequence));
    },
  };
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
  useEffect(() => () => { active.current?.stop(); active.current = null; }, []);

  function cancel() {
    active.current?.stop();
    active.current = null;
    setBusy(false);
  }

  async function run<T>(job: Request, retain?: (worker: ReferenceJob) => T) {
    active.current?.stop();
    const worker = active.current = new ReferenceJob();
    setBusy(true);
    try {
      const result = await worker.run<T>(job);
      if (active.current !== worker) return;
      if (retain) return retain(worker);
      worker.stop();
      return result;
    } catch (error) {
      worker.stop();
      if (active.current === worker) throw error;
    } finally {
      if (active.current === worker) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return {
    busy, cancel,
    parse: (input: AssemblyInput) => run<ParsedAssembly>({ type: "parse", input }),
    open: (input: ReferenceInput, chromosomes: Chromosomes, indexText?: string) =>
      run({ type: "open", input, chromosomes, indexText }, worker => reader(worker, input)),
  };
}
