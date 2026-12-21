import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, it } from "vitest";
import { createNotices } from "./embed-notices.mjs";
import { pdfExportOnly } from "./pdfExportOnly.mjs";

it("keeps the vector PDF engine and credits while excluding jsPDF's optional converters", async () => {
  const notices = createNotices();
  const { output } = await build({
    configFile: false, publicDir: false, envFile: false, logLevel: "error",
    plugins: [notices.plugin, pdfExportOnly()],
    build: {
      write: false,
      rollupOptions: {
        input: fileURLToPath(new URL("../src/lib/figureDownload.ts", import.meta.url)),
        preserveEntrySignatures: "strict",
      },
    },
  });
  const credits = await notices.text();
  expect(credits).toMatch(/^jspdf@/m);
  expect(credits).toMatch(/^svg2pdf\.js@/m);
  expect(credits).not.toMatch(/^(?:canvg|html2canvas|dompurify)@/m);
  expect(output.some(chunk => chunk.isDynamicEntry && chunk.facadeModuleId?.includes("jspdf/dist/"))).toBe(true);
});

it("leaves unrelated imports alone and fails closed on unsupported conversions", async () => {
  const plugin = pdfExportOnly();
  const importer = "/node_modules/jspdf/dist/jspdf.es.min.js";
  expect(plugin.resolveDynamicImport("dompurify", "/src/app.js")).toBeUndefined();
  expect(plugin.resolveDynamicImport("fflate", importer)).toBeUndefined();
  const code = plugin.load(plugin.resolveDynamicImport("dompurify", importer));
  const url = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
  const { default: converter } = await import(/* @vite-ignore */ url);
  for (const convert of [converter, converter.fromString, converter.sanitize]) {
    expect(() => convert("<svg/>")).toThrow(/jsPDF/);
  }
});
