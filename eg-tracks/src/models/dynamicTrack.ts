import TrackModel from "./TrackModel";

export const dynamicNames = {
  dynamic: "plot",
  dynamicbed: "BED",
  dynamichic: "Hi-C",
  dynamiclongrange: "long-range track",
};
type DynamicType = keyof typeof dynamicNames;
export type CompositeType = DynamicType | "matplot";

// Hub-defined palettes may live on the parent alone and can repeat across frames.
export function framePaletteColor(index: number, enabled?: boolean, colors?: string[]) {
  return enabled && colors?.length ? colors[index % colors.length] : undefined;
}

export function memberColor(track: TrackModel, index: number) {
  const { useDynamicColors, dynamicColors } = track.options ?? {};
  const palette = track.type === "matplot" ? undefined
    : framePaletteColor(index, useDynamicColors, dynamicColors);
  return palette || track.tracks?.[index]?.options?.color || "blue";
}

function assembly(track: TrackModel, primary: string) {
  return track.metadata?.genome || track.genome || primary;
}

export function canMatplot(tracks: TrackModel[]) {
  return tracks.length >= 2 && tracks.every(t => t.type === "bigwig" || t.type === "bedgraph");
}

export function dynamicType(tracks: TrackModel[], primary: string): DynamicType | null {
  if (tracks.length < 2) return null;
  const genome = assembly(tracks[0], primary);
  if (!tracks.every(t => assembly(t, primary) === genome)) return null;
  if (canMatplot(tracks)) return "dynamic";
  const type = tracks[0].type;
  if (!tracks.every(t => t.type === type)) return null;
  switch (type) {
    case "bed": return "dynamicbed";
    case "hic": return "dynamichic";
    case "longrange": return "dynamiclongrange";
    default: return null;
  }
}

export function createComposite(
  rows: TrackModel[], selected: TrackModel[], primary: string, type: CompositeType, id: string,
): TrackModel | null {
  // Use the current rows in display order. Menu options may contain DOM refs
  // and drawing defaults that do not belong in a session or a worker message.
  const ids = new Set(selected.map(t => String(t.id)));
  const sources = rows.filter(t => ids.has(String(t.id)));
  if (sources.length !== selected.length) return null;
  if (type === "matplot" ? !canMatplot(sources) : dynamicType(sources, primary) !== type) return null;

  const genome = assembly(sources[0], primary);
  const labels = sources.map(t => t.options?.label || t.label || t.name || "(unnamed track)");
  const colors = sources.map(t => t.options?.color);
  const useColors = colors.every(color => typeof color === "string" && color.length > 0);
  const tracks = sources.map((source, i) => ({
    ...source,
    id: id + "subtrack" + i,
    isSelected: false,
    changeConfigInitial: false,
    label: labels[i],
    metadata: { ...source.metadata, genome: assembly(source, primary) },
  }));

  // Inherit matching Hi-C settings so the controls describe the data on screen.
  const settings: Record<string, unknown> = {};
  if (type === "dynamichic" || type === "dynamiclongrange") {
    const keys = type === "dynamichic" ? ["height", "binSize", "normalization"] : ["height"];
    for (const key of keys) {
      const value = sources[0].options?.[key];
      if (value !== undefined && sources.every(t => t.options?.[key] === value)) settings[key] = value;
    }
  }

  return new TrackModel({
    id,
    type,
    name: type === "matplot" ? "matplot wrap" : `Dynamic ${dynamicNames[type]}`,
    genome,
    metadata: { genome },
    tracks,
    options: type === "matplot" ? {} : {
      ...settings,
      ...(type === "dynamic" && { steps: tracks.length, dynamicLabels: labels }),
      ...(type === "dynamicbed" && { backgroundColor: "white" }),
      ...(useColors && { dynamicColors: colors, useDynamicColors: true }),
    },
  });
}
