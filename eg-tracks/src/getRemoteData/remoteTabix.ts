import { TabixIndexedFile } from "@gmod/tabix";
import { RemoteFile } from "generic-filehandle";

// Rendering and isoform lookup must use the same coordinate index. Inspect
// only its path, keeping signed URLs intact for both file handles.
export function openRemoteTabix(url: string, indexUrl: string, cache: RequestCache, trackType: string) {
  const options = { overrides: { cache } };
  const filehandle = new RemoteFile(url, options);
  const index = new RemoteFile(indexUrl, options);
  const csi = trackType === "refbed" && /\.csi$/i.test(indexUrl.split(/[?#]/, 1)[0]);
  return new TabixIndexedFile({
    filehandle,
    ...(csi ? { csiFilehandle: index } : { tbiFilehandle: index }),
  });
}
