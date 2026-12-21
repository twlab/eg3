export function reserved(key: string) {
  return key === "prototype" || key in Object.prototype;
}

// Sequence names become object keys and appear before ":" in coordinates.
// Accessions and contig names may contain punctuation, including hyphens.
export function validChromosomeName(name: unknown): name is string {
  return typeof name === "string" && !!name && !/[\s:\p{Cc}]/u.test(name) && !reserved(name);
}

export function validBandRange(start: unknown, end: unknown, length?: number) {
  return typeof start === "number" && typeof end === "number" &&
    Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    start >= 0 && end > start && (length === undefined || end <= length);
}

// An assembly ID doubles as a JSON filename and an object key in sessions.
export function isSiteAssemblyId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value) &&
    value !== "index" && !reserved(value);
}
