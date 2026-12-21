import TrackModel from "wuepgg3-track/src/models/TrackModel";

export const ONE_TRACK_FILE_LIST = [
  "bigwig", "bigbed", "biggenepred", "hic", "biginteract", "g3d", "dynseq", "rgbpeak",
];

// Local hub entries refer to basenames, even in a folder selection. Never
// pair a transcript with an index picked arbitrarily from another directory.
export function localHubTracks(entries: unknown, files: File[]) {
  if (!Array.isArray(entries)) throw new Error("Expected a list of local tracks.");
  const byName = new Map<string, File | null>();
  for (const file of files) {
    byName.set(file.name, byName.has(file.name) ? null : file);
  }

  const tracks: TrackModel[] = [];
  let reason = "";
  for (const item of entries) {
    const filename = item?.filename;
    const type = typeof item?.type === "string" ? item.type.trim().toLowerCase() : "";
    if (!type || typeof filename !== "string" || !filename || filename.startsWith(".") ||
        filename === "hub.config.json" || /\.(tbi|bai|names\.tsv\.gz)$/.test(filename)) {
      reason ||= "Check the filename and type of each local track.";
      continue;
    }
    const data = byName.get(filename);
    const indexName = filename + (type === "bam" ? ".bai" : ".tbi");
    const needsIndex = !ONE_TRACK_FILE_LIST.includes(type);
    const index = needsIndex ? byName.get(indexName) : undefined;
    const names = type === "refbed" ? byName.get(filename + ".names.tsv.gz") : undefined;
    if (data === null || index === null || names === null) {
      reason ||= "Select only one copy of " + filename + " and its indexes.";
      continue;
    }
    if (!data || (needsIndex && !index)) {
      reason ||= "Include " + (!data ? filename : indexName) + " with the hub.";
      continue;
    }

    // Keep fileObj identical to files[0] so the gene picker can recognize
    // a searchable local track. Older two-file refBed hubs still display.
    tracks.push(new TrackModel({
      type, fileObj: data,
      files: index ? names ? [data, index, names] : [data, index] : undefined,
      name: item.name || filename,
      label: item.label || item.name || filename,
      flip: item.flip,
      options: item.options,
      metadata: item.metadata,
    }));
  }
  const skipped = entries.length - tracks.length;
  const message = tracks.length === 0
    ? "No tracks matched the file names in hub.config.json."
    : skipped ? "Skipped " + skipped + (skipped === 1 ? " track." : " tracks.") : "";
  return { tracks, warning: [message, reason].filter(Boolean).join(" ") };
}
