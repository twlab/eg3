// A root import pulls every Lodash method into the generated JS. Check
// workers separately because they are built in their own Rollup graphs.
/** @returns {import("vite").Plugin} */
export function checkLodash() {
  return {
    name: "check-lodash",
    apply: "build",
    renderChunk(_, chunk) {
      for (const [id, module] of Object.entries(chunk.modules)) {
        if (module.renderedLength && id.replaceAll("\\", "/").endsWith("/node_modules/lodash/lodash.js")) {
          this.error("Full Lodash bundled in " + chunk.fileName + ". Import individual methods instead.");
        }
      }
    },
  };
}
