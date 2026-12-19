export type UcscHub = {
  url: string;
  name: string;
  description: string;
  genomes: string[];
  descriptionUrl?: string;
};

export type UcscTrack = {
  name: string;
  type: string;
  url: string;
  indexUrl?: string;
  groupPath: string[];
  defaultSelected: boolean;
  options?: {
    color?: string;
    color2?: string;
    height?: number;
    yScale?: "fixed";
    yMin?: number;
    yMax?: number;
    searchTrix?: string;
    searchTrixIndex?: string;
  };
  metadata: Record<string, string>;
  showOnHubLoad: false;
};

// Metadata-only results have no file or index URL and cannot be used as tracks.
export type UcscPreview = Pick<UcscTrack, "name" | "groupPath" | "metadata" | "type"> & { url?: never };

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
function publicUrl(value: unknown, descriptor = false, local = false): value is string {
  if (typeof value !== "string" || !/^(https?|ftp):\/\/[^/]/i.test(value) || /[\\\s?#]/.test(value)) return false;
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (url.username || url.password) return false;
    if (local && ["localhost", "127.0.0.1", "[::1]"].includes(host) && url.origin === globalThis.location?.origin) {
      return true;
    }
    return (descriptor || url.protocol === "https:") && !url.port &&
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
      hubs.push({
        url: row.hubUrl, name, description: text(row.longLabel), genomes: [...new Set(genomes)],
        ...(publicUrl(row.descriptionUrl) && { descriptionUrl: row.descriptionUrl }),
      });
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

type Row = Record<string, unknown>;
type Node = {
  id: string;
  row: Row;
  parent: string;
  priority: number;
  children: Node[];
};

const MAX_DEPTH = 32;

// The API embeds each child under its track ID. In a text trackDb the parent
// is a separate row that can follow its children. Index both before linking.
function hierarchy(rows: Row) {
  const byId = new Map<string, Node>();
  let invalid = 0;
  function index(id: string, row: unknown, nestedUnder = "", depth = 0) {
    if (!isRow(row) || byId.has(id) || depth > MAX_DEPTH) {
      invalid++;
      return;
    }
    const legacy = text(row.superTrack).split(" ")[0];
    const ref = text(row.parent || row.subTrack).split(" ")[0] || (legacy !== "on" ? legacy : "");
    const p = typeof row.priority === "number" ? row.priority : Number(text(row.priority) || Infinity);
    byId.set(id, { id, row, parent: nestedUnder || ref, children: [], priority: Number.isFinite(p) ? p : Infinity });
    if (row.bigDataUrl) return;
    for (const [key, value] of Object.entries(row)) {
      if (isRow(value) && (value.parent || value.bigDataUrl || value.compositeTrack || value.container || value.view)) {
        index(key, value, id, depth + 1);
      }
    }
  }
  for (const [id, value] of Object.entries(rows)) index(id, value);

  const roots: Node[] = [];
  for (const node of byId.values()) {
    const parent = byId.get(node.parent);
    (parent ? parent.children : roots).push(node);
  }
  return { roots, byId, invalid };
}

function pairs(words: string[]) {
  const values = new Map<string, string>();
  for (const word of words) {
    const split = word.indexOf("=");
    if (split > 0 && split < word.length - 1) values.set(word.slice(0, split), word.slice(split + 1));
  }
  return values;
}

type Subgroups = Map<string, { title: string; labels: Map<string, string> }>;

function subgroups(row: Row, inherited: Subgroups) {
  const groups = new Map(inherited);
  for (const [field, value] of Object.entries(row)) {
    if (!/^subGroup\d+$/i.test(field)) continue;
    const [tag, title, ...labels] = text(value).split(" ");
    if (tag && title) groups.set(tag.toLowerCase(), { title: title.replace(/_/g, " "), labels: pairs(labels) });
  }
  return groups;
}

function trackMetadata({ row, id }: Node, group: string, format: string, definitions: Subgroups) {
  const metadata: Record<string, string> = { Group: group };
  const tags = new Map<string, string>();
  for (const [tag, value] of pairs(text(row.subGroups).split(" "))) {
    const key = tag.toLowerCase();
    const subgroup = definitions.get(key);
    const label = subgroup?.labels.get(value) || value;
    tags.set(key, label);
    // Keep arbitrary hub labels out of reserved fields such as metadata.genome.
    metadata["UCSC " + (subgroup?.title || tag)] = label;
  }
  metadata["UCSC track"] = text(id);
  metadata.Assay = tags.get("assay") || tags.get("view") || tags.get("datatype") || format;
  metadata.Sample = tags.get("sample") || tags.get("sampletype") || tags.get("celltype") ||
    tags.get("cellline") || tags.get("cell") || group;
  const description = text(row.longLabel);
  if (description) metadata.Description = description;
  return metadata;
}

function rgb(value: unknown) {
  const color = text(value);
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  if (!/^\d{1,3}(?:\s*,\s*\d{1,3}){2}$/.test(color)) return;
  const parts = color.split(",").map(Number);
  if (parts.every(n => n <= 255)) return "#" + parts.map(n => n.toString(16).padStart(2, "0")).join("");
}

type UrlCheck = (value: unknown) => value is string;

// Inherit display settings from the nearest view or composite but never copy
// arbitrary options, file URLs or scripts from a parent into a child.
function displayOptions(type: string, settings: Row, fileUrl: UrlCheck) {
  const options: NonNullable<UcscTrack["options"]> = {};
  const color = rgb(settings.color);
  if (color) options.color = color;
  if (type === "bigwig") {
    const negative = rgb(settings.altColor);
    if (negative) options.color2 = negative;
    const height = Number(text(settings.maxHeightPixels).split(":")[1]);
    if (Number.isInteger(height) && height >= 8 && height <= 1000) options.height = height;
    const limits = text(settings.viewLimits).split(":");
    if (["", "off"].includes(text(settings.autoScale).toLowerCase()) && limits.length === 2 && limits.every(Boolean)) {
      const [yMin, yMax] = limits.map(Number);
      if (Number.isFinite(yMin) && Number.isFinite(yMax) && yMin < yMax) {
        Object.assign(options, { yScale: "fixed", yMin, yMax });
      }
    }
  }
  // The Trix pair and an embedded name index are both needed for gene search.
  if (type === "biggenepred" && text(settings.searchIndex).split(/[, ]+/).includes("name") &&
      fileUrl(settings.searchTrix) && settings.searchTrix.endsWith(".ix") &&
      (settings.searchTrixIndex === undefined || fileUrl(settings.searchTrixIndex))) {
    options.searchTrix = settings.searchTrix;
    if (typeof settings.searchTrixIndex === "string") options.searchTrixIndex = settings.searchTrixIndex;
  }
  return Object.keys(options).length ? options : undefined;
}

function isSuper(row: Row) {
  return !row.bigDataUrl && /^on(?: |$)/i.test(text(row.superTrack)) && !row.compositeTrack && !row.container && !row.view;
}

function container({ children, row }: Node) {
  // The API may repeat compositeTrack or superTrack on data rows.
  return children.length > 0 || (!row.bigDataUrl && !!(row.compositeTrack || row.container || row.view || isSuper(row)));
}

function selected(node: Node, parent: Node | undefined) {
  const { row } = node;
  if (isSuper(row)) return /^on show$/i.test(text(row.superTrack));
  const setting = text(row.parent || row.subTrack).split(" ")[1];
  if (setting === "off") return false;
  // A composite's checked children inherit the container visibility. In a
  // supertrack, each member instead declares its own visibility.
  if (parent && !isSuper(parent.row) && !node.children.length) return setting === "on";
  const mode = text(row.visibility).toLowerCase();
  if (!mode && row.view) return true;
  return ["dense", "squish", "pack", "full", "show"].includes(mode);
}

export function convertUcscTracks(hub: UcscHub, rows: Row) {
  const { roots, byId, invalid } = hierarchy(rows);
  const local = globalThis.location?.origin === new URL(hub.url).origin;
  const fileUrl = (value: unknown): value is string => publicUrl(value, false, local);
  const files = new Set<string>();
  const tracks: UcscTrack[] = [];
  const preview: UcscPreview[] = [];
  // Count unsupported or unreachable leaves, including cycles, but exclude
  // structural containers. Only reachable leaves can become selectable.
  const candidates = invalid + [...byId.values()].filter(node => !container(node)).length;
  let insecure = 0;
  const inherited = ["type", "group", "color", "altColor", "itemRgb", "autoScale", "viewLimits", "maxHeightPixels"];

  function visit(siblings: Node[], ancestors: string[], settings: Row, groups: Subgroups, visible: boolean) {
    if (ancestors.length > MAX_DEPTH) return;
    for (const node of siblings.sort((a, b) => a.priority - b.priority)) {
      const { row, id, parent, children } = node;
      const parentNode = byId.get(parent);
      const enabled = visible && selected(node, parentNode);
      const groupPath = [...ancestors];
      if (!parentNode && parent) groupPath.unshift(parent);
      if (container(node)) {
        const label = text(row.longLabel) || text(row.shortLabel) || text(row.view) || text(id);
        const next = { ...settings };
        for (const key of inherited) if (row[key] !== undefined) next[key] = row[key];
        visit(children, [...groupPath, label], next, subgroups(row, groups), enabled);
        continue;
      }
      const { bigDataUrl: url } = row;
      const resolved = { ...settings, ...row };
      const format = text(resolved.type).split(" ")[0];
      const group = text(resolved.group).replace(/^hub_\d+$/, "");
      if (group && group !== groupPath[0]) groupPath.unshift(group);
      if (!groupPath.length) groupPath.push(hub.name);
      const name = text(row.shortLabel) || text(id);
      if (!fileUrl(url) || files.has(url)) {
        if (typeof url === "string" && /^http:\/\//i.test(url)) {
          insecure++;
          if (!tracks.length && name && publicUrl(url, true)) {
            preview.push({ name, groupPath, type: format, metadata: trackMetadata(node, groupPath[groupPath.length - 1], format, groups) });
          }
        }
        continue;
      }
      const type = formats.get(format.toLowerCase());
      const index = type && ["bam", "vcf", "bed"].includes(type) ? row.bigDataIndex : undefined;
      if (!name || !type || (type === "bam" && /\.cram$/i.test(url)) ||
          (index !== undefined && (!fileUrl(index) || /\.(crai|csi)$/i.test(index)))) {
        continue;
      }
      const options = displayOptions(type, resolved, fileUrl);
      tracks.push({
        name, url, groupPath, defaultSelected: enabled,
        type: type === "bigbed" && text(resolved.itemRgb).toLowerCase() === "on" ? "bigbedcolor" : type,
        ...(index && { indexUrl: index }),
        ...(options && { options }),
        metadata: trackMetadata(node, groupPath[groupPath.length - 1], format, groups),
        showOnHubLoad: false,
      });
      files.add(url);
    }
  }
  visit(roots, [], {}, new Map(), true);
  const skipped = candidates - tracks.length;
  // For HTTP-only hubs let users inspect the provider's sample list safely.
  const canPreview = !tracks.length && preview.length > 0 && preview.length === skipped;
  return { tracks, skipped, insecure, ...(canPreview && { preview }) };
}

export async function loadUcscHub(hub: UcscHub, genome: string, signal: AbortSignal) {
  if (!publicUrl(hub.url, true) || !ASSEMBLY.test(genome) || !hub.genomes.includes(genome)) {
    throw new Error("This UCSC hub does not list the selected assembly.");
  }
  // Keep containers in the result so their labels, settings and subgroups
  // are available to the chooser. Only registered hub IDs reach this API.
  const data = await request(
    `tracks?hubUrl=${encodeURIComponent(hub.url)};genome=${encodeURIComponent(genome)}`,
    signal,
  );
  const rows = data[genome];
  if (data.hubUrl !== hub.url || !isRow(rows)) throw new Error("Unexpected UCSC track listing.");
  return convertUcscTracks(hub, rows);
}
