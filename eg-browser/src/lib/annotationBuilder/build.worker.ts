import { buildAnnotation, type BuildInput, type BuildMessage } from "./build";

const send = (message: BuildMessage) => self.postMessage(message);
self.onmessage = async ({ data }: MessageEvent<BuildInput>) => {
  try {
    const result = await buildAnnotation(data, status => send({ status }));
    send({ result });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : "Could not convert this file." });
  }
};
