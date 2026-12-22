// The guide builds these versioned downloads from scripts/genome-examples.
// Keep the project bytes and annotation tools out of the initial Browser load.
export const examples = [
  { id: "yeast-r64-115", label: "Budding yeast", gene: "GAL1", geneId: "YBR020W", size: "12.1 MiB" },
  { id: "fly-4-115", label: "Fruit fly chr4", gene: "ey", geneId: "FBgn0005558", size: "1.4 MiB" },
] as const;

export type Example = typeof examples[number];

// Only the project worker calls this. Cancelling review terminates the worker,
// including a download or validation that is still in progress.
export async function downloadExample(id: Example["id"]) {
  const example = examples.find(e => e.id === id);
  if (!example) throw new Error("Unknown example project.");
  const name = example.id + ".eg3.zip";
  let remaining = 16 * 1024 * 1024;
  try {
    const response = await fetch("https://epgg.github.io/downloads/genomes/" + name, {
      credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok || !response.body) throw new Error();
    const limited = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        remaining -= chunk.byteLength;
        if (remaining < 0) throw new Error();
        controller.enqueue(chunk);
      },
    }));
    return new File([await new Response(limited).blob()], name, { type: "application/zip" });
  } catch {
    throw new Error("Could not download the example from the Browser guide. Check your connection and try again.");
  }
}
