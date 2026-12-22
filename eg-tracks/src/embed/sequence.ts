import FastaWorker from "../../../eg-browser/src/lib/fasta.worker?worker&inline";
import { ReferenceJob } from "../lib/referenceJob";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";
import { SequenceData } from "../models/SequenceData";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type { SequenceSource } from "../types/track-container";
import type { ViewerOptions } from "./api";

type Reference = NonNullable<ViewerOptions["reference"] | GenomeConfig["publicFasta"]>;
type Request =
  | { type: "open"; input: Reference; chromosomes: { name: string; length: number }[] }
  | { type: "read"; loci: IChromosomeInterval[] };

interface ViewerSequence extends SequenceSource {
  read(chr: string, start: number, end: number): Promise<string>;
  dispose(): void;
}

// One lazy reader per viewer. A ruler at chromosome scale and a gene search
// need neither the index nor any DNA, even when a public FASTA is configured.
export function createSequenceSource(
  config: GenomeConfig,
  reference?: ViewerOptions["reference"],
  onError?: (error: Error) => void,
): ViewerSequence | undefined {
  let input: Reference | undefined;
  if (reference !== undefined) {
    const { fasta, index, gzi } = reference;
    if (!(fasta instanceof File) || !(index instanceof File) || (gzi !== undefined && !(gzi instanceof File))) {
      throw new Error("Choose a local FASTA and its .fai index. Include .gzi for BGZF.");
    }
    input = { fasta, index, gzi };
  } else if (config.publicFasta) {
    input = config.publicFasta;
  } else {
    return;
  }

  let disposed = false;
  let latestDisplay = 0;
  let worker: ReferenceJob<Request> | undefined;
  let ready: Promise<void> | undefined;

  async function read(loci: IChromosomeInterval[]) {
    if (disposed || !input) throw new Error("The reference was detached.");
    if (loci.reduce((sum, { start, end }) => sum + (end - start), 0) > 1_000_000) {
      throw new RangeError("Zoom in to read at most 1,000,000 bases.");
    }
    if (!worker || worker.closed) {
      const chromosomes = config.genome._chromosomes.map(chr => ({ name: chr.getName(), length: chr.getLength() }));
      const job = worker = new ReferenceJob<Request>(new FastaWorker());
      ready = job.run<void>({ type: "open", input, chromosomes }).catch(error => {
        // Let the next request retry a transient error opening the index.
        job.stop();
        throw error;
      });
    }
    const job = worker;
    await ready;
    return job.run<string[]>({ type: "read", loci });
  }

  return {
    async read(chr, start, end) {
      const [sequence] = await read([{ chr, start, end }]);
      return sequence;
    },
    async getData(region) {
      const display = ++latestDisplay;
      const intervals = region.getGenomeIntervals();
      try {
        const sequences = await read(intervals.map(({ chr, start, end }) => ({ chr, start, end })));
        return sequences.map((sequence, i) => new SequenceData(intervals[i], sequence));
      } catch (error) {
        // A slow failure from an earlier pan must not mask the current result.
        if (!disposed && display === latestDisplay) {
          onError?.(error instanceof Error ? error : new Error("Could not read DNA."));
        }
        throw error;
      }
    },
    dispose() {
      disposed = true;
      input = undefined;
      worker?.stop();
      worker = undefined;
    },
  };
}
