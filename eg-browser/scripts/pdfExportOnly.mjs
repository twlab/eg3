// EG3 draws the figure with svg2pdf. Only jsPDF's html() and addSvgAsImage()
// use these optional converters. Scope the substitution to those dynamic
// imports so other callers (including any HTML sanitizer) stay untouched.
const converters = new Set(["canvg", "html2canvas", "dompurify"]);
const unavailable = "\0eg3:unsupported-pdf-conversion";

/** @returns {import("vite").Plugin} */
export function pdfExportOnly() {
  return {
    name: "eg3-pdf-export-only",
    apply: "build",
    resolveDynamicImport(id, importer) {
      if (typeof id === "string" && converters.has(id) &&
          importer.replaceAll("\\", "/").endsWith("/node_modules/jspdf/dist/jspdf.es.min.js")) {
        return unavailable;
      }
    },
    load(id) {
      if (id !== unavailable) return;
      // Fail closed on use, including sanitization. Throwing at module load
      // would break hosts that inline dynamic imports in a single bundle.
      return `
        export default function unsupported() {
          throw new Error("EG3 does not bundle jsPDF HTML or SVG rasterization.");
        }
        unsupported.sanitize = unsupported;
        unsupported.fromString = unsupported;
      `;
    },
  };
}
