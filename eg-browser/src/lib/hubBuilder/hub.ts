import type { ITrackModel } from "wuepgg3-track";
import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { reserved } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { isPrivateField } from "../../../../backend/api/view.mjs";
import { isLiveUrl, liveOptions } from "../../../../backend/api/live/view.mjs";
import { remoteTrackSearch } from "../../components/root-layout/tabs/tracks/destinations/remoteTrackSearch";

export interface HubRow {
  type: string;
  url: string;
  name: string;
  indexUrl?: string;
  searchIndex?: string | null;
  searchTrix?: string;
  searchTrixIndex?: string;
  querygenome?: string;
  label?: string;
  color?: string;
  height?: string;
  flip?: boolean;
  show?: boolean;
  fields?: [string, string][];
  display?: Record<string, string | number | boolean>;
}

export interface HubContext {
  genome: string;
  types: Set<string>;
  indexed: Set<string>;
  localFiles?: Map<string, File>;
}

const searchKeys = ["searchIndex", "searchTrix", "searchTrixIndex"];
const addressHint = "Use a full HTTP or HTTPS file URL without passwords, tokens or fragments.";

function webAddress(raw: string) {
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\\\s#]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.pathname.endsWith("/")) return;
    for (const key of url.searchParams.keys()) {
      if (/token|credential|signature|password|api[_-]?key|authorization|^sig$|^key$/i.test(key)) return;
    }
    return url.href;
  } catch {
    return;
  }
}

// Only carry over explicitly supported presentation fields. A session track
// can also contain local files, nested tracks, provider settings and private IDs.
export function fromView(track: ITrackModel, ctx: HubContext): HubRow | undefined {
  const { url, indexUrl, metadata, options = {} } = track;
  const type = (track.type || track.filetype || "").toLowerCase();
  const genome = metadata?.genome || track.genome;
  if (!ctx.types.has(type) || !isPortableTrack(track) || track.isText || track.tracks?.length ||
      !url || !isLiveUrl(url) || !isLiveUrl(indexUrl) ||
      (genome && genome !== ctx.genome) ||
      searchKeys.some(key => !isLiveUrl(options[key]))) return;

  const text = (v: unknown) => typeof v === "string" && !isPrivateField("", v) && !/https?:\/\/|blob:|data:|file:|url\s*\(/i.test(v) ? v : "";
  const label = text(options.label) || text(track.label);
  const name = text(track.name) || label || new URL(url).pathname.split("/").pop() || type;
  const display = Object.fromEntries(Object.entries(options).filter(([key, value]) =>
    liveOptions.includes(key) && !["label", "height", "color"].includes(key) &&
    (typeof value === "boolean" || Number.isFinite(value) || text(value))));
  const fields: [string, string][] = [];
  for (const key of ["Sample", "Assay"]) {
    const value = text(metadata?.[key]);
    if (value) fields.push([key, value]);
  }
  return {
    url, type, name, label: label || name, indexUrl, querygenome: text(track.querygenome),
    color: text(options.color), height: options.height == null ? "" : String(options.height),
    flip: (track.flip ?? options.flip) === true, fields, display,
    searchIndex: options.searchIndex, searchTrix: options.searchTrix, searchTrixIndex: options.searchTrixIndex,
  };
}

export function alignment(type: string) {
  return type === "genomealign" || type === "bigchain";
}

// The two hub formats use different source keys. Never serialize a File,
// internal row ID, or a draft value belonging to another track type.
export function compileHub(rows: HubRow[], { genome, types, indexed, localFiles }: HubContext) {
  const seen = new Set<string>();
  const issues = rows.map(() => [] as string[]);
  const entries = rows.map((row, i) => {
    const errors = issues[i];
    const { type, flip, display } = row;
    const name = row.name.trim();
    const label = row.label?.trim();
    const url = localFiles ? row.url : row.url.trim();
    const indexUrl = localFiles ? "" : row.indexUrl?.trim();
    const querygenome = alignment(type) ? row.querygenome?.trim() : "";
    if (!types.has(type)) errors.push("Choose a supported track type.");
    if (!name) errors.push("Enter a track name.");
    if (alignment(type) && !querygenome) errors.push("Enter the query assembly.");
    const key = localFiles ? url : webAddress(url);
    if (key && seen.has(key)) errors.push("This file is already in the hub.");
    if (key) seen.add(key);

    const options: Record<string, unknown> = { ...display };
    if (localFiles) {
      if (!localFiles.has(url)) errors.push("Select the local track file.");
      const suffix = type === "bam" ? ".bai" : ".tbi";
      if (indexed.has(type) && !localFiles.has(url + suffix)) errors.push("Include " + url + suffix + ".");
    } else {
      if (!key) errors.push(addressHint);
      if (indexUrl && !indexed.has(type)) errors.push("Remove the index URL or choose an indexed track type.");
      if (indexUrl && (type === "bam" ? /\.(csi|tbi)(?:\?|$)/i : /\.bai(?:\?|$)/i).test(indexUrl)) {
        errors.push("Check the coordinate index format for this track type.");
      }
      if (indexUrl && !webAddress(indexUrl)) errors.push("Check the index URL. " + addressHint);
      if (indexed.has(type) && url.includes("?") && !indexUrl) errors.push("Provide a separate index URL for this file.");
      if (indexUrl && indexUrl === url) errors.push("Choose a different file for the coordinate index.");
      if (type !== "refbed" && indexUrl && /\.csi(?:\?|$)/i.test(indexUrl)) errors.push("CSI is supported here for refBed only.");
      const search = remoteTrackSearch({ ...row, url });
      if (!search.valid) errors.push(search.trix?.error || search.trix?.indexError || "Check the gene search index URL.");
      for (const field of searchKeys) {
        const v = search.options[field];
        if (!v) continue;
        if (typeof v !== "string" || !webAddress(v) || v === url || v === indexUrl) {
          errors.push("Choose a separate public file for " + field + ".");
        } else options[field] = v;
      }
      if (options.searchTrix && options.searchTrix === options.searchTrixIndex) errors.push("Use separate .ix and .ixx files.");
    }
    if (row.color?.trim()) {
      const color = row.color.trim();
      if (/url\s*\(|var\s*\(/i.test(color) || (typeof CSS !== "undefined" && !CSS.supports("color", color))) {
        errors.push("Choose a valid track color.");
      }
      options.color = color;
    }
    if (row.height) {
      const h = Number(row.height);
      if (!Number.isSafeInteger(h) || h <= 0) errors.push("Height must be a positive whole number.");
      options.height = h;
    }
    const metadata: Record<string, string> = { genome };
    for (const [rawKey, rawValue] of row.fields ?? []) {
      const term = rawKey.trim(), value = rawValue.trim();
      if (!term && !value) continue;
      if (!term || !value) errors.push("Fill in both the metadata term and value.");
      else if (term.length > 128) errors.push("Use up to 128 characters per metadata term.");
      else if (reserved(term) || /^(genome|track type)$/i.test(term) || isPrivateField(term, value) || Object.prototype.hasOwnProperty.call(metadata, term)) {
        errors.push("Choose a unique metadata term other than “" + term + "”.");
      } else metadata[term] = value;
    }
    return {
      type, name, ...(label && label !== name && { label }),
      ...(localFiles ? { filename: url } : { url, showOnHubLoad: row.show !== false }),
      ...(indexUrl && { indexUrl }), ...(querygenome && { querygenome }),
      ...(flip && { flip: true }), ...(Object.keys(options).length > 0 && { options }), metadata,
    };
  });
  const valid = rows.length > 0 && issues.every(list => !list.length);
  const shown = localFiles ? rows.length : rows.filter(row => row.show !== false).length;
  return { entries, issues, valid, shown, json: valid ? JSON.stringify(entries, null, 2) + "\n" : "" };
}

export function exampleHub(): HubRow[] {
  return [
    { name: "GENCODE v50", type: "refbed", searchIndex: null,
      url: "https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz",
      fields: [["Assay", "Gene annotation"]] },
    { name: "PhyloP 100-way", type: "bigwig", height: "62", color: "#11689c",
      url: "https://vizhub.wustl.edu/public/hg38/conservation/hg38.phyloP100way.bw",
      fields: [["Assay", "Conservation"]] },
    { name: "PhastCons 100-way", type: "bigwig", height: "48", color: "#168375", show: false,
      url: "https://vizhub.wustl.edu/public/hg38/conservation/hg38.phastCons100way.bw",
      fields: [["Assay", "Conservation"]] },
  ];
}
