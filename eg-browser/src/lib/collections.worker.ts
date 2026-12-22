import { parse4dn, parseEncode } from "./collectionRows";
import { pageSize, type Request, type Result, type Filters } from "./collections";

function send(data: Result) {
  self.postMessage(data);
}

async function readCatalog(url: string) {
  const response = await fetch(url, {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
  // Count decoded bytes. The largest current catalog is under 25 MiB.
  let remaining = 48 * 1024 * 1024;
  const limited = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      remaining -= chunk.byteLength;
      if (remaining < 0) throw new Error("Catalog is too large.");
      controller.enqueue(chunk);
    },
  }));
  return new Response(limited).text();
}

// A worker owns one category. Only choices and a page of results cross back
// into React, even when many thousands of files match the current filters.
async function load({ url, assembly, category }: Exclude<Request, Filters>) {
  const text = await readCatalog(url);
  const rows = category === "4dn" ? parse4dn(text, assembly) : parseEncode(text, assembly, category);
  const values = (field: "assay" | "output") =>
    [...new Set(rows.map(row => row[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const index = rows.map(({ sample, target, accession, assay, output, lab, experiment, dataset, replicate, type }) =>
    [sample, target, accession, assay, output, lab, experiment, dataset, replicate, type].join(" ").toLowerCase());
  send({ assays: values("assay"), outputs: values("output") });
  return ({ query, assay, output, page }: Filters) => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const found = [];
    let count = 0;
    for (const [i, row] of rows.entries()) {
      if ((assay && row.assay !== assay) || (output && row.output !== output) ||
          !terms.every(term => index[i].includes(term))) continue;
      if (count >= page * pageSize && found.length < pageSize) found.push(row);
      count++;
    }
    send({ rows: found, count, page, query });
  };
}

let search: ((filters: Filters) => void) | undefined;
let latest: Filters | undefined;
self.onmessage = ({ data }: MessageEvent<Request>) => {
  if ("url" in data) {
    load(data).then(run => {
      search = run;
      if (latest) run(latest);
    }).catch(error => send({ error: error.message || "Cannot read this catalog." }));
  } else {
    latest = data;
    search?.(data);
  }
};
