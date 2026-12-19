import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import type { Match } from "./sources";

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps the shared Tabix index usable when the first transcript lookup is canceled", async () => {
  const url = "https://example.org/model.refbed.gz";
  const match: Match = {
    source: { url, indexUrl: url + ".tbi", namesUrl: url + ".names.tsv.gz", label: "Genes" },
    chr: "chr1",
    hit: { symbol: "Gene", chrom: "chr1", start: 100, end: 200, strand: "+",
      geneId: "", matched: "Gene", rank: 0 },
  };
  // A valid empty TBI header exercises Tabix's actual shared parse promise
  // without requiring a BGZF track or a network connection.
  const header = Buffer.alloc(36);
  header.write("TBI\x01");
  const fetchIndex = vi.fn(async () => new Response(new Uint8Array(gzipSync(header))));
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("fetch", fetchIndex);
  const { loadIsoforms } = await import("./isoforms");

  // React Strict Mode cleans up and immediately repeats the mount effect.
  const first = new AbortController();
  const canceled = loadIsoforms(match, first.signal);
  first.abort();
  const active = loadIsoforms(match, new AbortController().signal);
  await Promise.all([
    expect(canceled).rejects.toMatchObject({ name: "AbortError" }),
    expect(active).resolves.toEqual([]),
  ]);
  expect(fetchIndex).toHaveBeenCalledTimes(1);
});
