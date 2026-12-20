import type BedRecord from "../models/BedRecord";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";

// 4DN publishes its small insulation boundaries as ordinary gzip without a
// Tabix index. A track option alone must never trigger a whole-file download.
export function isFourDnBoundaryUrl(url: string) {
  return typeof url === "string" &&
    /^https:\/\/4dn-open-data-public\.s3\.amazonaws\.com\/fourfront-webprod\/wfoutput\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/4DNFI[A-Z0-9]{7}\.bed\.gz$/.test(url);
}

const MiB = 1024 * 1024;
const MAX_ROWS = 50_000;
const tooLarge = "4DN boundary file exceeds the size limit.";
type Boundaries = Map<string, BedRecord[]>;

function limited(bytes: number) {
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes -= chunk.length;
      if (bytes < 0) throw new Error(tooLarge);
      controller.enqueue(chunk);
    },
  });
}

async function load(url: string, reload: boolean): Promise<Boundaries> {
  const response = await fetch(url, {
    mode: "cors",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: reload ? "reload" : "default",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  if (!response.body) throw new Error("Empty 4DN boundary file.");

  // Limit both sides of decompression even when Content-Length is absent.
  const blob = await new Response(response.body.pipeThrough(limited(2 * MiB))).blob();
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  const text = await new Response(stream.pipeThrough(limited(4 * MiB))).text();
  const rows = text.trimEnd().split(/\r?\n/, MAX_ROWS + 1);
  if (rows.length > MAX_ROWS) throw new Error(tooLarge);

  const byChr: Boundaries = new Map();
  for (const line of rows) {
    if (!line || line.startsWith("#") || /^(track|browser)\s/.test(line)) continue;
    const columns = line.split("\t", 13);
    const [chr, left, right] = columns;
    const start = Number(left);
    const end = Number(right);
    if (!chr || !/^\d+$/.test(left) || !/^\d+$/.test(right) || columns.length > 12 ||
        !Number.isSafeInteger(end) || end <= start) {
      throw new Error("Invalid 4DN boundary BED record.");
    }
    const record: BedRecord = { chr, start, end, n: columns.length };
    for (let i = 3; i < columns.length; i++) record[i] = columns[i];
    if (!byChr.has(chr)) byChr.set(chr, []);
    byChr.get(chr)!.push(record);
  }
  if (!byChr.size) throw new Error("Empty 4DN boundary file.");
  return byChr;
}

// Keep two parsed files per worker. A reload replaces even a pending read.
const recent = new Map<string, Promise<Boundaries>>();

export async function fetchFourDnBoundaries(
  url: string,
  loci: IChromosomeInterval[],
  reload = false,
) {
  const task = (!reload && recent.get(url)) || load(url, reload);
  recent.delete(url);
  recent.set(url, task);
  if (recent.size > 2) recent.delete(recent.keys().next().value!);

  const byChr = await task.catch((error) => {
    if (recent.get(url) === task) recent.delete(url);
    throw error;
  });
  // Match TabixSource's grouped output and zero-based, half-open BED intervals.
  return loci.map(({ chr, start, end }) => ({
    chr,
    data: start < end
      ? (byChr.get(chr) ?? []).filter((row) => row.start < end && row.end > start)
      : [],
  }));
}
