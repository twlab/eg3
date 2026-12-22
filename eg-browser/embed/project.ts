import type { ViewerOptions } from "wuepgg3-track/src/embed/api";
import type { Project } from "../src/lib/genomeProject/model";
import ProjectWorker from "../src/lib/genomeProject/project.worker?worker&inline";
import type { Response } from "../src/lib/genomeProject/project.worker";

/** Check an EG3 project off the main thread and return local-only viewer options. */
export async function openGenomeProject(
  file: File,
  { signal }: { signal?: AbortSignal } = {},
): Promise<ViewerOptions> {
  signal?.throwIfAborted();
  if (typeof File === "undefined" || !(file instanceof File)) throw new TypeError("Choose a genome project ZIP.");

  const worker = new ProjectWorker();
  let cancel: (() => void) | undefined;
  try {
    const { genome, region, tracks, reference } = await new Promise<Project>((resolve, reject) => {
      cancel = () => reject(signal?.reason);
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onerror = worker.onmessageerror = () => reject(new Error("Could not read the genome project."));
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        if ("status" in data) return;
        if ("project" in data) resolve(data.project);
        else reject(new Error("error" in data ? data.error : "Unexpected genome project response."));
      };
      worker.postMessage({ file });
    });
    signal?.throwIfAborted();

    // The recipient chose local files only. Do not follow a public FASTA
    // link or forward arbitrary URLs from a project supplied by someone else.
    const { id, name, chromosomes, defaultRegion, cytobands } = genome;
    return {
      genomeName: id,
      customGenome: { id, name, chromosomes, defaultRegion, ...(cytobands && { cytobands }) },
      viewRegion: region,
      tracks: [
        { type: "ruler", name: "Ruler" },
        ...tracks.map(({ label, options, flip, files }) => ({
          type: "refbed", name: files[0].name, label, flip, options: { ...options, label },
          fileObj: files[0], files, metadata: { genome: id },
        })),
      ],
      ...(reference && { reference }),
    };
  } finally {
    if (cancel) signal?.removeEventListener("abort", cancel);
    worker.terminate();
  }
}
