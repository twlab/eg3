import { openProject, packProject } from "./project";
import type { Project } from "./model";

export type Request = { project: Project } | { file: File };
export type Response = { status: string } | { error: string } | { project: Project } | { archive: Blob };

const send = (message: Response) => self.postMessage(message);
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const progress = (status: string) => send({ status });
    if ("project" in data) send({ archive: await packProject(data.project, progress) });
    else send({ project: await openProject(data.file, progress) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "Could not process this project." });
  }
};
