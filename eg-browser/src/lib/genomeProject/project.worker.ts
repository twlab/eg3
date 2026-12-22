import { downloadExample, type Example } from "./examples";
import { packGenomeHub } from "./hosted";
import type { HubOptions } from "./hubOptions";
import { openProject, packProject } from "./project";
import type { Project } from "./model";

export type Request = { project: Project; hub?: HubOptions } | { file: File } | { example: Example["id"] };
export type Response = { status: string } | { error: string } | { project: Project } | { archive: Blob };

const send = (message: Response) => self.postMessage(message);
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const progress = (status: string) => send({ status });
    if ("example" in data) {
      progress("Downloading example…");
      const project = await openProject(await downloadExample(data.example), progress);
      if (project.genome.id !== data.example || !project.reference || !project.tracks.length) {
        throw new Error("The download does not match the selected example.");
      }
      send({ project });
    } else if ("file" in data) send({ project: await openProject(data.file, progress) });
    else if (data.hub) send({ archive: await packGenomeHub(data.project, data.hub, progress) });
    else send({ archive: await packProject(data.project, progress) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "Could not process this project." });
  }
};
