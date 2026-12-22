// Keep native imports in an ES module. The server's JSX transform would
// otherwise try to resolve these downloadable browser modules at build time.
export async function openExample(host, { id, embedUrl, readerUrl, projectUrl, signal }) {
  const [{ createBrowser }, { openGenomeProject }, response] = await Promise.all([
    import(/* webpackIgnore: true */ embedUrl),
    import(/* webpackIgnore: true */ readerUrl),
    fetch(projectUrl, { signal }),
  ]);
  if (!response.ok) throw Error("Missing project");
  const zip = new File([await response.blob()], id + ".eg3.zip");
  const options = await openGenomeProject(zip, { signal });
  return createBrowser(host, { ...options, signal });
}
