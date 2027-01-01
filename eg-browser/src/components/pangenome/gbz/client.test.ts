import { expect, it, vi } from "vitest";
import { createGraphReader, type Reply, type Request } from "./client";
import { VisitLimitError } from "./visitLimit";

it("identifies a recoverable graph visit limit by the worker code alone", async () => {
  let limited = true;
  vi.stubGlobal("Worker", class {
    onmessage!: (e: { data: Reply }) => void;
    postMessage({ token, type }: Request) {
      if (type === "open") this.onmessage({ data: { token, result: { name: "test", haplotypes: [] } } });
      else this.onmessage({ data: limited ? { token, error: "Limit", code: "visit-limit" }
        : { token, error: new VisitLimitError().message } });
    }
    terminate() {}
  });
  const reader = createGraphReader();
  try {
    await reader.open({ url: "https://example.org/graph.gbz.db" });
    const interval = { sample: "GRCh38", haplotype: 0, contig: "chr1", start: 0, end: 50000 };
    await expect(reader.query(interval)).rejects.toBeInstanceOf(VisitLimitError);
    limited = false;
    await expect(reader.query(interval)).rejects.not.toBeInstanceOf(VisitLimitError);
  } finally {
    reader.dispose();
    vi.unstubAllGlobals();
  }
});
