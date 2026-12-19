export type UcscHub = {
  url: string;
  name: string;
  description: string;
  genomes: string[];
};

type UcscTrack = {
  name: string;
  type: string;
  url: string;
  indexUrl?: string;
  options?: { searchTrix: string };
  metadata: Record<string, string>;
  showOnHubLoad: false;
};

const API = "https://api.genome.ucsc.edu/list/";
const ASSEMBLY = /^[A-Za-z0-9][\w.-]*$/;

function isRow(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim() : "";
}

// Some public hub IDs (including GENCODE Updates) still start with http or ftp.
// Only UCSC receives these IDs. Files opened by the browser must use HTTPS.
function publicUrl(value: unknown, descriptor = false): value is string {
  if (typeof value !== "string" || !/^(https?|ftp):\/\/[^/]/i.test(value) || /[\\\s?#]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname;
    return (descriptor || url.protocol === "https:") && !url.username && !url.password && !url.port &&
      /^[a-z0-9.-]+\.[a-z]+$/.test(host) && !/\.(localhost|local|internal)$/.test(host);
  } catch {
    return false;
  }
}

async function request(path: string, signal: AbortSignal) {
  const response = await fetch(API + path, {
    signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
  });
  if (!response.ok) throw new Error(`UCSC returned HTTP ${response.status}.`);
  const data: unknown = await response.json();
  if (!isRow(data) || data.error) throw new Error("UCSC could not return this listing.");
  return data;
}

export async function listUcscHubs(signal: AbortSignal): Promise<UcscHub[]> {
  const { publicHubs } = await request("publicHubs", signal);
  if (!Array.isArray(publicHubs)) throw new Error("Unexpected UCSC public hub list.");
  const hubs: UcscHub[] = [];
  for (const row of publicHubs) {
    if (!isRow(row) || !publicUrl(row.hubUrl, true) || typeof row.dbList !== "string") continue;
    const name = text(row.shortLabel);
    const genomes = row.dbList.split(",").map(id => id.trim()).filter(id => ASSEMBLY.test(id));
    if (name && genomes.length) {
      hubs.push({ url: row.hubUrl, name, description: text(row.longLabel), genomes: [...new Set(genomes)] });
    }
  }
  return hubs;
}

// Map declared formats rather than inferring gene models from .bb extensions.
// UCSC uses the same "bam" type for BAM and CRAM. EG3 only reads BAM + BAI.
const formats = new Map([
  ["bigwig", "bigwig"], ["bigbed", "bigbed"], ["bignarrowpeak", "bigbed"],
  ["biggenepred", "biggenepred"], ["biginteract", "biginteract"], ["hic", "hic"],
  ["bam", "bam"], ["vcftabix", "vcf"], ["vcfphasedtrio", "vcf"], ["bedtabix", "bed"],
]);

function trackMetadata(row: Record<string, unknown>, id: string, hub: UcscHub, format: string) {
  const subgroups = new Map<string, string>();
  for (const pair of text(row.subGroups).split(" ")) {
    const [key, value] = pair.split("=");
    if (key && value) subgroups.set(key.toLowerCase(), value);
  }
  const parent = text(row.parent).split(" ")[0];
  const group = text(row.group).replace(/^hub_\d+$/, "");
  const sample = subgroups.get("sample") || subgroups.get("sampletype") || subgroups.get("celltype");
  const assay = subgroups.get("assay") || subgroups.get("view") || subgroups.get("datatype");
  const metadata: Record<string, string> = {
    Group: parent || group || hub.name,
    Assay: assay || format,
    "UCSC track": text(id),
  };
  // The combined WashU/UCSC facet table hides rows without a Sample.
  metadata.Sample = sample || metadata.Group;
  const description = text(row.longLabel);
  if (description) metadata.Description = description;
  return metadata;
}

export async function loadUcscHub(hub: UcscHub, genome: string, signal: AbortSignal) {
  if (!publicUrl(hub.url, true) || !ASSEMBLY.test(genome) || !hub.genomes.includes(genome)) {
    throw new Error("This UCSC hub does not list the selected assembly.");
  }
  const data = await request(
    `tracks?hubUrl=${encodeURIComponent(hub.url)};genome=${encodeURIComponent(genome)};trackLeavesOnly=1`,
    signal,
  );
  const rows = data[genome];
  if (data.hubUrl !== hub.url || !isRow(rows)) throw new Error("Unexpected UCSC track listing.");

  // The same file can appear in several UCSC composites. Keep its first
  // supported occurrence, and import only plain display fields from that row.
  const files = new Set<string>();
  const tracks: UcscTrack[] = [];
  const entries = Object.entries(rows);
  for (const [id, row] of entries) {
    if (!isRow(row) || !publicUrl(row.bigDataUrl) || files.has(row.bigDataUrl)) continue;
    const format = text(row.type).split(" ")[0];
    const type = formats.get(format.toLowerCase());
    if (!type || (type === "bam" && /\.cram$/i.test(row.bigDataUrl))) continue;
    const index = ["bam", "vcf", "bed"].includes(type) ? row.bigDataIndex : undefined;
    if (index !== undefined && (!publicUrl(index) || /\.(crai|csi)$/i.test(index))) continue;
    const name = text(row.shortLabel) || text(id);
    if (!name) continue;
    const track: UcscTrack = {
      type: type === "bigbed" && text(row.itemRgb).toLowerCase() === "on" ? "bigbedcolor" : type,
      url: row.bigDataUrl,
      ...(index && { indexUrl: index }),
      name,
      metadata: trackMetadata(row, id, hub, format),
      showOnHubLoad: false,
    };
    // EG3 looks up transcript IDs in the embedded name index after searching
    // the external .ix/.ixx pair. Neither index is sufficient on its own.
    if (type === "biggenepred" && text(row.searchIndex).split(",").includes("name") &&
        publicUrl(row.searchTrix) && row.searchTrix.endsWith(".ix")) {
      track.options = { searchTrix: row.searchTrix };
    }
    tracks.push(track);
    files.add(row.bigDataUrl);
  }
  return { tracks, skipped: entries.length - tracks.length };
}
