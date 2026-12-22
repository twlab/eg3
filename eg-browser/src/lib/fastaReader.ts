import { useEffect, useRef, useState } from "react";
import type { SequenceSource } from "wuepgg3-track";
import { ReferenceJob, type IndexProgress } from "wuepgg3-track/src/lib/referenceJob";
import { SequenceData } from "wuepgg3-track/src/models/SequenceData";
import type { Chromosomes, LocalFastaFiles, ReferenceInput } from "./fastaBytes";
import type { AssemblyInput, ParsedAssembly, Request } from "./fasta.worker";
import { copyOnly } from "./rememberedFiles/storage";
import FastaWorker from "./fasta.worker?worker";

export type { IndexProgress } from "wuepgg3-track/src/lib/referenceJob";
type FastaJob = ReferenceJob<Request>;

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

function reader(job: FastaJob, input: ReferenceInput, generated?: File): FastaReader {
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
  const job = new ReferenceJob<Request>(new FastaWorker());
  const ready = job.run({ type: "open", input, chromosomes }).then(() => reader(job, input));
  return { ready, cancel: () => job.stop() };
}

// Only a successful attachment hands the worker to the session. Replacing a
// pending operation or unmounting its panel cancels network and parsing work.
export function useFastaJob() {
  const active = useRef<FastaJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<IndexProgress>();
  useEffect(() => () => { active.current?.stop(); active.current = null; }, []);

  function cancel() {
    active.current?.stop();
    active.current = null;
    setProgress(undefined);
    setBusy(false);
  }

  async function run<T>(operation: (worker: FastaJob) => Promise<T>, retain = false) {
    active.current?.stop();
    setProgress(undefined);
    const worker = active.current = new ReferenceJob<Request>(new FastaWorker(), setProgress);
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
