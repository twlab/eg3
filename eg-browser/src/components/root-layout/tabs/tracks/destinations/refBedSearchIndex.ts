function remoteUrl(value: string) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
  } catch {
    // An incomplete URL is normal while typing.
  }
}

function defaultIndex(fileUrl: string) {
  const file = fileUrl.trim();
  if (!file || /^[\\/]/.test(file)) return "";
  // The remote track form also accepts a bare host (with an optional port).
  const bare = !/^[a-z][a-z0-9+.-]*:/i.test(file) || /^[^/:]+:\d+\//.test(file);
  const url = remoteUrl(bare ? `https://${file}` : file);
  if (!url || url.pathname.endsWith("/")) return "";
  // A signed URL authorizes the track file only.
  return url.origin + url.pathname + ".names.tsv.gz";
}

export function refBedSearchIndex({
  url,
  searchIndex,
  options = {},
}: {
  url: string;
  searchIndex?: string | null;
  options?: Record<string, unknown>;
}) {
  const suggested = defaultIndex(url);
  const configured = typeof options?.searchIndex === "string" ? options.searchIndex : "";
  // null tracks the file URL after "Use default". An explicit "" disables
  // search even when the user originally supplied the URL in Options JSON.
  const value = searchIndex === null ? suggested : searchIndex ?? configured;
  const index = value.trim();
  const resolved = { ...options };
  if (index) resolved.searchIndex = index;
  else delete resolved.searchIndex;
  return { value, suggested, valid: !index || !!remoteUrl(index), options: resolved };
}
