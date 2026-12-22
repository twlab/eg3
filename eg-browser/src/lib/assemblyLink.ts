export type AssemblyLink = { url: string; position?: string } | { error: string };

export function assemblyBrowserLink(assembly: string, base: string) {
  const url = new URL(base);
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  url.searchParams.set("genomeUrl", assembly);
  return url.href;
}

export function parseAssemblyLink(params: URLSearchParams): AssemblyLink | undefined {
  if (!params.has("genomeUrl")) return;
  const urls = params.getAll("genomeUrl");
  const positions = params.getAll("position");
  if (urls.length !== 1 || positions.length > 1 ||
    [...params.keys()].some(key => key !== "genomeUrl" && key !== "position")) {
    return { error: "Use one genomeUrl and an optional position. Open other Browser links separately." };
  }
  return { url: urls[0], position: positions[0] };
}

// Consume the link once, before mounting analytics. Refresh should return to
// the user's active session, including any changes made after opening.
export function captureAssemblyLink() {
  const link = parseAssemblyLink(new URLSearchParams(window.location.search));
  if (link) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.hash);
  return link;
}
