// Serve the downloaded bytes unmodified from another origin. Context routes
// include the workers that read the name index, Tabix blocks and reference.
export async function serveGenomeHub(page, folder, files) {
  const requests = new Set();
  const ranges = new Set();
  const headers = {
    "access-control-allow-origin": "*", "access-control-allow-headers": "*",
    "access-control-expose-headers": "Content-Range", "accept-ranges": "bytes",
  };
  await page.context().route(folder + "**", route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const name = request.url().slice(folder.length);
    const bytes = files[name];
    if (!bytes || request.method() !== "GET") return route.abort();
    requests.add(name);
    const body = Buffer.from(bytes);
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range);
    if (!range) return route.fulfill({ headers, body });
    ranges.add(name);
    const start = Number(range[1]), end = Math.min(Number(range[2] || Infinity), body.length - 1);
    return route.fulfill({ status: 206, body: body.subarray(start, end + 1),
      headers: { ...headers, "content-range": "bytes " + start + "-" + end + "/" + body.length } });
  });
  return { requests, ranges };
}
