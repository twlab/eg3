import { posix } from "node:path";

// Limit this to panels and the color picker. Single-file embeds and dev
// builds keep their usual imports. Never derive a script URL from an error.
const importers = [
  "/components/navbar/NavBar.tsx",
  "/components/root-layout/RootLayout.tsx",
  "/components/root-layout/tabs/tracks/projectDestinations.ts",
  "/trackConfigs/config-menu-components.tsx/ColorPicker.tsx",
];

// Some browsers remember a failed import for the lifetime of the page.
// Share in-flight and successful requests. After a failure, wait for the UI
// to ask again, then give only that chunk a new module URL.
const runtime = `
const __eg3Chunks = new Map();
function __eg3LoadChunk(file, load) {
  let entry = __eg3Chunks.get(file);
  if (!entry) {
    entry = { attempt: 0, promise: null };
    __eg3Chunks.set(file, entry);
  }
  if (!entry.promise) {
    const request = entry.attempt ? import(file + "?retry=" + entry.attempt) : load();
    entry.promise = request.catch(error => {
      entry.attempt++;
      entry.promise = null;
      throw error;
    });
  }
  return entry.promise;
}
`;

/** @returns {import("vite").Plugin} */
export function retryChunks() {
  return {
    name: "eg3-retry-chunks",
    apply: "build",
    renderDynamicImport({ format, moduleId, chunk, targetChunk }) {
      if (format !== "es" || !targetChunk) return;
      const source = moduleId.replaceAll("\\", "/");
      if (!importers.some(suffix => source.endsWith(suffix))) return;
      // Rollup fills in the same content hash in both paths. Keep the literal
      // import for Vite preloads and Rollup's namespace selection after it.
      const file = "./" + posix.relative(posix.dirname(chunk.fileName), targetChunk.fileName);
      return { left: `__eg3LoadChunk(${JSON.stringify(file)}, () => import(`, right: "))" };
    },
    renderChunk(code) {
      // Put the computed import after Vite's preload markers.
      if (code.includes("__eg3LoadChunk(")) return { code: code + runtime, map: null };
    },
  };
}
