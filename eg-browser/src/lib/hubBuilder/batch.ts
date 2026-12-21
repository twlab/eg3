export interface BatchTrack {
  url: string;
  type: string;
  name: string;
  indexUrl?: string;
  searchIndex?: string;
  searchTrix?: string;
  searchTrixIndex?: string;
}

const formats = new Set([
  "bigwig", "bigbed", "biggenepred", "biginteract", "rgbpeak", "bedgraph", "bed", "bedcolor",
  "refbed", "qbed", "vcf", "bam", "hic", "g3d", "methylc", "modbed", "categorical", "hammock",
  "longrange", "longrangecolor", "pairwise", "snv", "snv2", "dynseq", "omero4dn",
]);

function trackType(name: string) {
  const file = name.toLowerCase().replace(/\.(gz|bgz|bgzf)$/, "");
  const extension = file.slice(file.lastIndexOf(".") + 1);
  if (file === extension) return "";
  if (extension === "bw") return "bigwig";
  if (extension === "bb" || extension === "bigbed") {
    return file.match(/\.(biggenepred|biginteract|rgbpeak)\.[^.]+$/)?.[1] || "bigbed";
  }
  return formats.has(extension) ? extension : "";
}

// Match on paths, keeping the complete address for each file. An index may
// have its own query string. Never copy one file's query onto another file.
function pathOf(url: string, local: boolean) {
  if (local) return url;
  try {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname;
  } catch {
    return url.split(/[?#]/, 1)[0]; // The editor reports invalid addresses.
  }
}

function register(map: Map<string, BatchTrack | null>, key: string, track: BatchTrack) {
  map.set(key, map.has(key) ? null : track);
}

export function batchTracks(inputs: string[], local: boolean) {
  const tracks: BatchTrack[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const data = new Map<string, BatchTrack | null>();
  const trix = new Map<string, BatchTrack | null>();
  const indexes: { url: string; name: string; base: string; suffix: string }[] = [];

  for (const input of inputs) {
    const url = local ? input : input.trim();
    if (!url.trim() || (local && (url === "hub.config.json" || url.startsWith(".")))) continue;
    const path = pathOf(url, local);
    const name = path.slice(path.lastIndexOf("/") + 1);
    if (seen.has(url)) {
      errors.push("Duplicate file: " + name);
      continue;
    }
    seen.add(url);
    const suffix = path.match(/\.(names\.tsv\.gz|tbi|csi|bai|ixx?)$/i)?.[0];
    if (suffix) {
      indexes.push({ url, name, base: path.slice(0, -suffix.length), suffix: suffix.toLowerCase() });
      continue;
    }

    const track = { url, name, type: trackType(name) };
    tracks.push(track);
    register(data, path, track);
    if (track.type === "bigbed" || track.type === "biggenepred") {
      // Both genes.ix and genes.bb.ix are in use.
      register(trix, path, track);
      register(trix, path.slice(0, path.lastIndexOf(".")), track);
    }
  }

  for (const { url, name, base, suffix } of indexes) {
    const field = suffix === ".ix" ? "searchTrix" : suffix === ".ixx" ? "searchTrixIndex"
      : suffix === ".names.tsv.gz" ? "searchIndex" : "indexUrl";
    const isTrix = field === "searchTrix" || field === "searchTrixIndex";
    const track = (isTrix ? trix : data).get(base);
    if (!track) {
      errors.push((track === null ? "Ambiguous index: " : "No matching track for ") + name);
    } else if (track.type && (
      (field === "searchIndex" && track.type !== "refbed") ||
      (field === "indexUrl" && ((suffix === ".bai") !== (track.type === "bam")))
    )) {
      errors.push("Check the track type and index for " + name);
    } else if (track[field]) {
      errors.push("Multiple indexes for " + track.name);
    } else {
      track[field] = url;
      if (isTrix) track.type = "biggenepred";
      if (field === "searchIndex" && !track.type) track.type = "refbed";
    }
  }
  for (const track of tracks) {
    if (track.searchTrixIndex && !track.searchTrix) errors.push("Missing .ix file for " + track.name);
  }
  return { tracks, errors };
}
