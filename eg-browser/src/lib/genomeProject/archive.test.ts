import { strToU8, unzipSync, zipSync } from "fflate";
import { expect, it } from "vitest";
import { MAX_PROJECT_BYTES } from "./limits";
import { readArchive, writeArchive } from "./archive";

const member = new File(["genes"], "original name");
const project = (bytes: BlobPart) => new File([bytes], "project.zip");
const stored = () => zipSync({ "genome.json": strToU8("{}"), "genes.gz": strToU8("genes") }, { level: 0 });

it("exports a standard stored ZIP and reopens files with their portable names and bytes", async () => {
  const bytes = new Uint8Array(2 * 1024 * 1024 + 5);
  bytes.set([0, 255, 99, 128], bytes.length - 4);
  const source = new Map([
    ["genome.json", member],
    ["track-001.refbed.gz", new File([bytes], "original name")],
    ["empty.txt", new File([], "empty")],
  ]);
  const blob = await writeArchive(source);
  expect(blob.type).toBe("application/zip");
  const archive = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const files = await readArchive(project(blob));
  expect([...files.keys()]).toEqual([...source.keys()]);
  for (const [name, file] of source) {
    expect(files.get(name)?.name).toBe(name);
    const expected = Buffer.from(await file.arrayBuffer());
    expect(Buffer.from(archive[name]).equals(expected)).toBe(true);
    expect(Buffer.from(await files.get(name)!.arrayBuffer()).equals(expected)).toBe(true);
  }
});

it("accepts plain stored headers and checks the payload CRC independently", async () => {
  const bytes = stored();
  expect(await (await readArchive(project(bytes))).get("genes.gz")?.text()).toBe("genes");
  bytes[30 + "genome.json".length] ^= 1;
  await expect(readArchive(project(bytes))).rejects.toThrow(/damaged/);
});

it("detects a damaged stream descriptor, inconsistent local name, missing directory and appended data", async () => {
  const blob = await writeArchive(new Map([["genome.json", member]]));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  for (const position of [30, 30 + "genome.json".length + member.size + 4]) {
    const corrupt = bytes.slice();
    corrupt[position] ^= 1;
    await expect(readArchive(project(corrupt))).rejects.toThrow(/damaged/);
  }
  await expect(readArchive(project(blob.slice(0, -1)))).rejects.toThrow(/damaged/);
  await expect(readArchive(project(new Blob([blob, "extra"])))).rejects.toThrow(/damaged/);
});

it("rejects non-stored data, encrypted entries, inconsistent sizes and overlapping offsets", async () => {
  await expect(readArchive(project(zipSync({ data: strToU8("text") })))).rejects.toThrow(/compressed/);
  const bytes = stored();
  const view = new DataView(bytes.buffer);
  const directory = view.getUint32(bytes.length - 6, true);
  bytes[directory + 8] |= 1;
  await expect(readArchive(project(bytes))).rejects.toThrow(/Encrypted/);
  bytes[directory + 8] = 0;
  view.setUint32(directory + 24, 123, true);
  await expect(readArchive(project(bytes))).rejects.toThrow(/damaged/);
  view.setUint32(directory + 24, 2, true);
  view.setUint32(directory + 46 + "genome.json".length + 42, 0, true);
  await expect(readArchive(project(bytes))).rejects.toThrow(/damaged/);
});

it("refuses ambiguous, path-like or reserved names on import and export", async () => {
  for (const name of ["../genes", "sub/genes", "sub\\genes", "/data", "C:genes", "bad\0.txt",
    "bad\n", "gene.", "géne", "CON.txt", "a".repeat(256)]) {
    const entries = new Map([[name, member]]);
    await expect(writeArchive(entries)).rejects.toThrow(/unsafe/);
    const archive = project(zipSync({ [name]: strToU8("data") }, { level: 0 }));
    await expect(readArchive(archive)).rejects.toThrow();
  }
  await expect(writeArchive(new Map([["a", member], ["A", member]]))).rejects.toThrow(/duplicate/);
  const duplicate = zipSync({ a: strToU8("a"), A: strToU8("b") }, { level: 0 });
  await expect(readArchive(project(duplicate))).rejects.toThrow(/duplicate/);
});

it("limits file counts and payload bytes before allocating space for entries", async () => {
  const members = new Map(Array.from({ length: 307 }, (_, i) => [String(i), member] as const));
  await expect(writeArchive(members)).rejects.toThrow(/306/);
  members.delete("306");
  expect((await readArchive(project(await writeArchive(members)))).size).toBe(306);
  const tooBig = { size: MAX_PROJECT_BYTES + 1 } as File;
  await expect(writeArchive(new Map([["one", tooBig]]))).rejects.toThrow(/256 MiB/);
  await expect(readArchive({ size: MAX_PROJECT_BYTES + 1024 * 1024 } as File)).rejects.toThrow(/256 MiB/);
  const bytes = stored();
  const view = new DataView(bytes.buffer);
  view.setUint32(view.getUint32(bytes.length - 6, true) + 24, MAX_PROJECT_BYTES + 1, true);
  await expect(readArchive(project(bytes))).rejects.toThrow(/256 MiB/);
});
