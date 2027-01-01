import type { HaplotypeSummary, PathBounds } from "./bounds";
import type { IntervalQuery, SubgraphJson } from "./subgraph";
import { VisitLimitError } from "./visitLimit";

export type GraphSummary = { name: string; haplotypes: HaplotypeSummary[]; sourceHash?: string; indexFormat?: number };
type Reference = Pick<PathBounds, "sample" | "contig" | "haplotype">;
export type GraphInput = File | { file: File; index: File } | { url: string; indexUrl?: string };
interface Operations {
  open: [GraphInput, GraphSummary];
  bounds: [Reference, PathBounds | null];
  query: [IntervalQuery, SubgraphJson];
}

type Operation = keyof Operations;
export type Request = {
  [K in Operation]: { token: number; type: K; input: Operations[K][0] }
}[Operation];
type Result = Operations[Operation][1];
export type Reply = { token: number } & ({ result: Result } | { error: string; code?: "visit-limit" });

/** An isolated reader for one panel. Closing it interrupts SQLite and releases the File. */
export function createGraphReader() {
  let instance: Worker | undefined;
  let disposed = false;
  let token = 0;
  const pending = new Map<number, {
    finish: (reply: Reply) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  function stop(error: string) {
    instance?.terminate();
    instance = undefined;
    for (const [token, { finish, timer }] of pending) {
      clearTimeout(timer);
      finish({ token, error });
    }
    pending.clear();
  }

  function start() {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const request = pending.get(data.token);
      if (!request) return;
      clearTimeout(request.timer);
      pending.delete(data.token);
      request.finish(data);
    };
    worker.onerror = worker.onmessageerror = () => {
      if (instance === worker) stop("The pangenome worker failed. Reopen the graph to try again.");
    };
    return worker;
  }

  async function request<K extends Operation>(type: K, input: Operations[K][0]): Promise<Operations[K][1]> {
    if (disposed) throw new Error("This graph is closed.");
    if (type === "open") {
      stop("Another graph was opened.");
      instance = start();
    }
    if (!instance) throw new Error("Reopen the graph to continue.");
    const worker = instance;
    const id = ++token;
    const reply = await new Promise<Reply>((finish, reject) => {
      // Malformed inputs must not trap the panel in an uninterruptible walk.
      const timer = setTimeout(() => stop("The graph took too long to read. Reopen a smaller graph."), 30_000);
      pending.set(id, { finish, timer });
      try {
        worker.postMessage({ token: id, type, input });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
    if ("error" in reply) {
      if (reply.code === "visit-limit") throw new VisitLimitError();
      throw new Error(reply.error);
    }
    return reply.result as Operations[K][1];
  }

  return {
    open: (input: GraphInput) => request("open", input),
    bounds: (path: Reference) => request("bounds", path),
    query: (interval: IntervalQuery) => request("query", interval),
    dispose() {
      disposed = true;
      stop("This graph is closed.");
    },
  };
}

export type GraphReader = ReturnType<typeof createGraphReader>;
