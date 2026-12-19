// UCSC hub.txt / genomes.txt / trackDb stanza syntax and include directives.
// https://genome.ucsc.edu/goldenPath/help/hgTrackHubHelp.html
const FILE_LIMIT = 32 * 1024 * 1024;
const HUB_LIMIT = 2 * FILE_LIMIT;
const MAX_FILES = 128;
const MAX_DEPTH = 12;
const MAX_STANZAS = 100_000;

type Stanza = Record<string, string>;
type HubFile = { url: string; text: string };
type UcscHubText = {
  name: string;
  description: string;
  descriptionUrl?: string;
  rows: Record<string, Stanza>;
};

// Metadata paths can be relative to a file in another directory. Never send
// credentials to a referenced host or let a remote hub read a local service.
function metadataUrl(path: string, base?: string) {
  let url: URL;
  try {
    url = new URL(path, base ?? globalThis.location?.href);
  } catch {
    throw new Error("Invalid hub file URL.");
  }
  const local = url.origin === globalThis.location?.origin && (!base || new URL(base).origin === url.origin) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const publicHost = /^[a-z0-9.-]+\.[a-z]+$/i.test(url.hostname) && !/\.(localhost|local|internal)$/.test(url.hostname);
  if (!path.trim() || /[\\\r\n\t]/.test(path) || url.username || url.password ||
      !(local || (url.protocol === "https:" && publicHost))) {
    throw new Error("Hub files require a public HTTPS URL without embedded credentials.");
  }
  url.hash = "";
  return url.href;
}

// The first file can still be a WashU hub on a mirror or internal host.
// Validate UCSC roots in readUcscHub and all referenced files before fetching.
function hubUrl(path: string) {
  const url = new URL(path);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP or HTTPS URL without embedded credentials.");
  }
  return url.href;
}

export async function readHubText(
  url: string, signal: AbortSignal, format: "auto" | "ucsc" = "ucsc",
): Promise<HubFile> {
  signal.throwIfAborted();
  const source = format === "auto" ? hubUrl(url) : metadataUrl(url);
  let response: Response;
  try {
    response = await fetch(source, {
      credentials: "omit", referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    });
  } catch {
    signal.throwIfAborted();
    throw new Error("Could not read the hub file. Check the URL and the host’s CORS settings.");
  }
  const file = format === "auto" ? hubUrl(response.url || source) : metadataUrl(response.url || source, source);
  if (!response.ok || !response.body) throw new Error("Hub file request failed (HTTP " + response.status + ").");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  let largeJson = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes > FILE_LIMIT && !largeJson) {
        // Existing WashU JSON5 arrays can start with a comment and have no
        // size cap. Every native root is also checked in readUcscHub.
        largeJson = format === "auto" && /^\s*(?:\[|\/)/.test(text);
        if (!largeJson) throw new Error("Hub file exceeds 32 MiB.");
      }
    }
    text += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (/^\s*</.test(text) || text.includes("\0")) {
    throw new Error("Expected a hub text file. Check for a web page, login or binary file at this URL.");
  }
  return { text, url: file };
}

export function looksLikeUcscHub(text: string): boolean {
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    const line = match[0].trim();
    if (line && !line.startsWith("#")) return /^(hub|genome|track|include)\s+/.test(line);
  }
  return false;
}

function stanzas(text: string): Stanza[] {
  const result: Stanza[] = [];
  let current: Stanza | undefined;
  // Recognize the start of each stanza even when there is no intervening
  // blank line, as in consecutive includes and some generated trackDb files.
  const unfolded = text.replace(/\\[ \t]*\r?\n[ \t]*/g, " ");
  for (const match of unfolded.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    const line = match[0].trim();
    if (!line) {
      current = undefined;
      continue;
    }
    if (line.startsWith("#")) continue;
    const split = line.search(/\s/);
    const key = split < 0 ? line : line.slice(0, split);
    const value = split < 0 ? "" : line.slice(split).trim();
    if (key === "hub" || key === "genome" || key === "track" || key === "include") {
      if (!value) throw new Error("Missing UCSC " + key + " value.");
      if (result.length >= MAX_STANZAS) throw new Error("Too many UCSC hub entries.");
      current = Object.create(null) as Stanza;
      result.push(current);
    }
    // An unrecognized stanza must not overwrite fields of the preceding one.
    if (current) current[key] = value;
  }
  return result;
}

function fieldUrl(path: string, base: string) {
  try {
    const url = new URL(path, base);
    if (path && !url.username && !url.password && /^https?:$/.test(url.protocol)) return url.href;
  } catch {
    // The track converter skips unavailable files without dropping other tracks.
  }
  return "";
}

function label(value: string) {
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

/** Read the selected assembly only. Track data and description pages stay unloaded. */
export async function readUcscHub(
  url: string, genome: string, signal: AbortSignal, initialText?: string,
): Promise<UcscHubText> {
  signal.throwIfAborted();
  const root = initialText === undefined
    ? await readHubText(url, signal)
    : { url: metadataUrl(url), text: initialText };
  const rows: Record<string, Stanza> = Object.create(null);
  const visited = new Set([root.url]);
  const active = new Set([root.url]);
  let remaining = HUB_LIMIT;
  let count = 0;

  function parse(file: HubFile) {
    const size = new TextEncoder().encode(file.text).byteLength;
    if (size > FILE_LIMIT) throw new Error("Hub file exceeds 32 MiB.");
    remaining -= size;
    if (remaining < 0) throw new Error("Combined UCSC hub files exceed 64 MiB.");
    return stanzas(file.text);
  }

  async function load(path: string, base: string, depth: number) {
    const target = metadataUrl(path, base);
    if (active.has(target)) throw new Error("Circular UCSC hub file reference.");
    if (visited.has(target)) return;
    if (depth > MAX_DEPTH || visited.size >= MAX_FILES) throw new Error("Too many UCSC hub files or nested includes.");
    const file = await readHubText(target, signal);
    if (active.has(file.url)) throw new Error("Circular UCSC hub file reference.");
    visited.add(target);
    active.add(file.url);
    return file;
  }

  async function collect(entries: Stanza[], base: string, depth: number): Promise<void> {
    for (const entry of entries) {
      signal.throwIfAborted();
      if (entry.include) {
        const path = entry.include.split(/\s+/, 1)[0];
        const file = await load(path, base, depth + 1);
        if (file) {
          await collect(parse(file), file.url, depth + 1);
          active.delete(file.url);
        }
        continue;
      }
      if (!entry.track) throw new Error("Expected track or include settings in trackDb.");
      if (++count > MAX_STANZAS) throw new Error("Too many UCSC hub entries.");
      const id = entry.track.split(/\s+/, 1)[0];
      if (rows[id]) throw new Error("Duplicate UCSC track identifier: " + id);
      for (const key of ["bigDataUrl", "bigDataIndex", "searchTrix", "searchTrixIndex"]) {
        if (key in entry) entry[key] = fieldUrl(entry[key], base);
      }
      rows[id] = entry;
    }
  }

  let entries = parse(root);
  const hub = entries[0]?.hub ? entries.shift() : undefined;
  let base = root.url;
  if (hub?.genomesFile) {
    const file = await load(hub.genomesFile, base, 0);
    if (!file) throw new Error("Invalid UCSC genomes file.");
    base = file.url;
    entries = parse(file);
  }
  if (hub || entries[0]?.genome) {
    const selected = entries.findIndex(item => item.genome === genome);
    if (selected < 0) {
      const ids = entries.filter(item => item.genome).map(item => item.genome);
      if (!ids.length) throw new Error("Missing genome declaration in UCSC hub.");
      throw new Error("This hub does not list " + genome + ". Available assemblies include " + ids.slice(0, 8).join(", ") + ".");
    }
    const assembly = entries[selected];
    if (assembly.trackDb) {
      const file = await load(assembly.trackDb, base, 0);
      if (!file) throw new Error("Invalid UCSC trackDb reference.");
      base = file.url;
      entries = parse(file);
    } else {
      // useOneFile puts tracks directly after their genome stanza.
      const next = entries.findIndex((entry, index) => index > selected && entry.genome);
      entries = entries.slice(selected + 1, next < 0 ? undefined : next);
    }
  }

  await collect(entries, base, 0);
  if (!count) throw new Error("No track definitions for " + genome + " in this UCSC hub.");
  const name = label(hub?.shortLabel || hub?.hub || new URL(root.url).hostname);
  const description = label(hub?.longLabel || "");
  const descriptionUrl = hub?.descriptionUrl && fieldUrl(hub.descriptionUrl, root.url);
  return { name, description, ...(descriptionUrl?.startsWith("https://") && { descriptionUrl }), rows };
}
