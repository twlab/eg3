export type IndexProgress = { bytes: number; total: number };

// One worker owns the index, byte cache and any outstanding reads for a
// reference. Files are structured-cloned as handles, never read in full.
export class ReferenceJob<Request> {
  private nextId = 0;
  private pending = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();
  private stopped = false;

  constructor(private readonly worker: Worker, progress?: (value: IndexProgress) => void) {
    this.worker.onmessage = ({ data }) => {
      const callback = this.pending.get(data.id);
      if (!callback) return;
      if (data.progress) return progress?.(data.progress);
      this.pending.delete(data.id);
      if (data.error) callback.reject(new Error(data.error));
      else callback.resolve(data.result);
    };
    this.worker.onmessageerror = this.worker.onerror = () =>
      this.stop("Could not run the FASTA reader. Try reconnecting the files.");
  }

  get closed() {
    return this.stopped;
  }

  async run<T>(job: Request): Promise<T> {
    if (this.stopped) throw new Error("The reference was detached.");
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: result => resolve(result as T), reject });
      try {
        this.worker.postMessage({ id, job });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  stop(message = "Cancelled") {
    if (this.stopped) return;
    this.stopped = true;
    this.worker.terminate();
    this.pending.forEach(({ reject }) => reject(new Error(message)));
    this.pending.clear();
  }
}
