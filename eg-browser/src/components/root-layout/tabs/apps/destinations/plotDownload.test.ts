import { strFromU8, unzipSync } from "fflate";
import { expect, it, vi } from "vitest";
import { downloadBlob, pngBlob } from "@/lib/figureDownload";
import type { PlotAnalysis } from "./plotAnalysis";
import { downloadPlot, plotArchive } from "./plotDownload";

// Chrome checks cover rasterization. Keep these tests focused on the contents
// of the bundle, including incomplete scatter pairs and non-ASCII labels.
vi.mock("@/lib/figureDownload", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/figureDownload")>(),
  downloadBlob: vi.fn(),
  pngBlob: vi.fn(),
}));

const scatter: PlotAnalysis = {
  format: "eg3-plot", version: 1, browserVersion: "64.4.0",
  genome: "hg38", setName: "β / cells",
  tracks: [
    { type: "bigwig", label: "Signal α", color: "red" },
    { type: "bedgraph", label: "Signal β", color: "blue" },
  ],
  flanking: { type: 0, upstream: 0, downstream: 0 },
  regions: ["A", "B", "C"].map((name, i) => ({
    name, chr: "chr1", chromosomeLength: 1000, start: i * 200, end: i * 200 + 100, strand: "+",
  })),
  selected: [1], hidden: [], page: 0, color: "blue", kind: "scatter", size: 12,
  means: [{ x: 1, y: 2 }, { x: null, y: 1 }, { x: 2, y: 1 }],
};

it("archives both images, the full analysis and the meaning of highlighted and missing pairs", async () => {
  const raster = { svg: "<svg/>", width: 2700, height: 1800 };
  const image = new Uint8Array([137, 80, 78, 71]);
  vi.mocked(pngBlob).mockResolvedValueOnce(new Blob([image]));
  const archive = await plotArchive(scatter, "<svg>β</svg>", raster);
  expect(pngBlob).toHaveBeenCalledWith(raster, 1);
  expect(archive.type).toBe("application/zip");
  const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  expect(Object.keys(files).sort()).toEqual(["README.txt", "analysis.json", "figure.png", "figure.svg", "values.tsv"]);
  expect(files["figure.png"]).toEqual(image);
  expect(strFromU8(files["figure.svg"])).toBe("<svg>β</svg>");
  expect(JSON.parse(strFromU8(files["analysis.json"]))).toEqual(scatter);
  const readme = strFromU8(files["README.txt"]);
  expect(readme).toContain("Pearson R = -1 across 2 complete pairs");
  expect(readme).toContain("2700 × 1800");
  expect(readme).toContain("Signal α");
  expect(readme).toContain("Open analysis");
});

it("exports tables without reading the SVG and sanitizes the source name only in the filename", async () => {
  await downloadPlot({} as SVGSVGElement, scatter, "csv", 3);
  const [file, name] = vi.mocked(downloadBlob).mock.calls[0];
  expect(name).toBe("scatter-hg38-β-cells.csv");
  expect(file.type).toBe("text/csv;charset=utf-8");
  expect(await file.text()).toContain("hg38,β / cells,");
});

it("includes the row and cluster conventions in a comparison archive and rejects a missing raster", async () => {
  const heat: PlotAnalysis = {
    ...scatter, kind: "heatmap", selected: [], dataPoints: 50,
    layout: { order: "cluster", k: 2, indices: [2, 1, 0], groups: [2, 1, 1], shared: true },
    values: [1, 2, 3].map(n => Array(50).fill(n)), comparisons: [{ values: [4, 5, 6].map(n => Array(50).fill(n)) }],
  };
  vi.mocked(pngBlob).mockResolvedValueOnce(new Blob());
  const zip = await plotArchive(heat, "<svg/>", { svg: "<svg/>", width: 900, height: 600 });
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const readme = strFromU8(files["README.txt"]);
  expect(readme).toContain("Deterministic k-means");
  expect(readme).toContain("Color scales are shared");
  expect(readme).toContain("Cluster 0 means unassigned");
  expect(readme).toContain("display_row starts at 1 at the top");
  expect(strFromU8(files["values.tsv"]).trim().split("\n")).toHaveLength(301);
  const svg = {
    cloneNode: () => ({
      removeAttribute() {}, setAttribute() {},
      querySelectorAll: (selector: string) => selector.startsWith("image") ? [{}] : [],
    }),
  } as unknown as SVGSVGElement;
  await expect(downloadPlot(svg, heat, "svg", 1)).rejects.toThrow(/could not be drawn/);
});
