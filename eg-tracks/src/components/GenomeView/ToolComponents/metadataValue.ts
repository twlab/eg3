// Hierarchical metadata is displayed by its last level. A hub may supply
// a name and color instead of a plain string. Use that same label everywhere.
export function metadataValue(raw: unknown) {
  const value = Array.isArray(raw) ? raw[raw.length - 1] : raw;
  const named = value !== null && typeof value === "object";
  const label = named ? value.name : value;
  return {
    name: typeof label === "string" || typeof label === "number" || typeof label === "boolean"
      ? String(label) : "",
    color: named && typeof value.color === "string" ? value.color : undefined,
  };
}
