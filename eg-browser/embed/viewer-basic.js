import { client } from "./client.js";
export const GenomeViewer = client(() => import("./viewer-basic-runtime.js"));
