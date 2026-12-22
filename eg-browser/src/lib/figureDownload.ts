export interface Figure {
  svg: string;
  unsupportedPdfText?: boolean;
  width: number;
  height: number;
}

// jsPDF's built-in Helvetica cannot encode arbitrary Unicode. Do not
// generate a file with corrupted labels. The minus sign is mapped below.
export function needsUnicodeFont(text: string) {
  return /[^\t\n\r\u0020-\u007E\u00A0-\u00FF\u2212]/u.test(text);
}

export function pdfIssue(figure: Figure) {
  if (figure.unsupportedPdfText) {
    return "The PDF font can’t display some characters in this figure. Use SVG or PNG to preserve the text.";
  }
  // jsPDF silently clamps each edge at 14,400 points. CSS pixels are 72/96 pt.
  if (Math.max(figure.width, figure.height) * 72 / 96 > 14400) {
    return "PDF pages cannot exceed 19,200 pixels per side. Choose fewer tracks or download SVG.";
  }
  return "";
}

export function pngIssue({ width, height }: Pick<Figure, "width" | "height">, scale: number): string {
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  if (!Number.isFinite(w + h) || w < 1 || h < 1 || scale <= 0) return "Choose a valid PNG size.";
  if (w > 16384 || h > 16384 || w * h > 32_000_000) {
    return "PNG is limited to 32 megapixels and 16,384 pixels per side. Reduce the scale or download SVG.";
  }
  return "";
}

export function figureName(genome: string, region: string, title: string): string {
  const clean = (value: string) => value.trim().normalize()
    .replace(/\.(svg|png|pdf)$/i, "")
    .replace(/[^\p{L}\p{N}\p{M}._]+/gu, "-")
    .replace(/^[._-]+|[._-]+$/g, "");
  const name = clean(title) || clean([genome, region.replace(/,/g, "")].join("-")) || "EG3-figure";
  // Leave room for the extension even with four-byte characters. Avoid Windows device names.
  const stem = Array.from(name).slice(0, 60).join("").replace(/[._-]+$/, "");
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem) ? "EG3-" + stem : stem;
}

function svgBlob(figure: Figure) {
  return new Blob([figure.svg], { type: "image/svg+xml;charset=utf-8" });
}

export async function pngBlob(figure: Figure, scale: number) {
  const issue = pngIssue(figure, scale);
  if (issue) throw new Error(issue);
  const url = URL.createObjectURL(svgBlob(figure));
  const canvas = document.createElement("canvas");
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    canvas.width = Math.round(figure.width * scale);
    canvas.height = Math.round(figure.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(), "image/png");
    });
  } catch {
    throw new Error("Unable to render the PNG. Try a smaller scale or download SVG.");
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

async function pdfBlob(figure: Figure) {
  const issue = pdfIssue(figure);
  if (issue) throw new Error(issue);
  const { svg, width, height } = figure;
  try {
    const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
    // Preserve negative axis values with jsPDF's built-in font encoding.
    const doc = new DOMParser().parseFromString(svg.replace(/\u2212/g, "-"), "image/svg+xml");
    if (doc.documentElement.localName !== "svg") throw new Error();
    // svg2pdf fetches non-inline images on its own. Keep conversion local.
    for (const image of doc.querySelectorAll("image")) {
      const src = image.getAttribute("xlink:href") || image.getAttribute("href");
      if (src && !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(src)) throw new Error();
    }
    const pdf = new jsPDF({
      orientation: width > height ? "landscape" : "portrait",
      unit: "px", hotfixes: ["px_scaling"], format: [width, height], compress: true,
    });
    await svg2pdf(doc.documentElement, pdf, { width, height });
    return pdf.output("blob");
  } catch {
    throw new Error("Unable to create this PDF. Download SVG to keep the figure editable.");
  }
}

export async function downloadFigure(
  figure: Figure, format: "svg" | "png" | "pdf", baseName: string, scale: number,
  record?: object,
): Promise<void> {
  if (!figure.svg || !Number.isFinite(figure.width + figure.height) || figure.width <= 0 || figure.height <= 0) {
    throw new Error("The figure is empty. Retake the screenshot and try again.");
  }
  const blob = format === "pdf" ? await pdfBlob(figure)
    : format === "png" ? await pngBlob(figure, scale) : svgBlob(figure);
  if (record) {
    const { figureArchive } = await import("./figureArchive");
    downloadBlob(await figureArchive(blob, format, baseName, record), baseName + ".zip");
    return;
  }
  downloadBlob(blob, baseName + "." + format);
}

export function downloadBlob(blob: Blob, filename: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } catch {
    throw new Error("Unable to start the download. Check the browser’s download permissions.");
  } finally {
    link.remove();
    // Some browsers still need the URL after the click event finishes.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
