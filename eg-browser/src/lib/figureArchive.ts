import { Zip, ZipPassThrough } from "fflate";

// Store the original export without recompressing a PNG or PDF. Feed the
// checksum in chunks so large figures never need a single JS byte buffer.
export async function figureArchive(
  image: Blob, format: "svg" | "png" | "pdf", stem: string, record: object,
): Promise<Blob> {
  const recordName = stem + ".figure.json";
  // Unlike an anchor's download attribute, ZIP entries can create paths.
  if (!stem || /[\\/:<>|?*"\p{Cc}]/u.test(stem) || new TextEncoder().encode(recordName).length > 255) {
    throw new Error("Choose a shorter figure title without path separators.");
  }
  const parts: Blob[] = [];
  const zip = new Zip((error, bytes) => {
    if (error) throw error;
    if (bytes.length) parts.push(new Blob([bytes]));
  });
  const entry = new ZipPassThrough(stem + "." + format);
  zip.add(entry);
  const chunk = 1024 * 1024;
  for (let offset = 0; offset < image.size; offset += chunk) {
    entry.push(new Uint8Array(await image.slice(offset, offset + chunk).arrayBuffer()));
  }
  entry.push(new Uint8Array(), true);
  const metadata = new ZipPassThrough(recordName);
  zip.add(metadata);
  metadata.push(new TextEncoder().encode(JSON.stringify(record, null, 2) + "\n"), true);
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
