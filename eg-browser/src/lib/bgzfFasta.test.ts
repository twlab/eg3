import { readFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { openBgzf } from "./bgzfFasta";

// Use the same bgzip/samtools example as the guide. Compare random access
// against an independent sequential decompressor, including original newlines.
const file = new URL("../../../docs/static/downloads/local/example-bgzf.fa.gz", import.meta.url);
const data = new Uint8Array(readFileSync(file));
const index = new Uint8Array(readFileSync(new URL(file.href + ".gzi")));
const plain = new Uint8Array(gunzipSync(data));
const pair = (i: number) => new DataView(index.buffer).getUint32(8 + 16 * i, true);

function source(bytes: Uint8Array = data) {
  return {
    size: bytes.length,
    read: vi.fn(async (start: number, end: number) => bytes.subarray(start, end)),
  };
}

describe("BGZF FASTA", () => {
  it("matches sequential decompression across block boundaries and at EOF", async () => {
    const reference = await openBgzf(source(), index);
    expect(reference.size).toBe(plain.length);
    for (const [start, end] of [[0, 20], [65260, 65301], [65280, 65281], [125320, 130560],
      [195830, 195850], [plain.length - 10, plain.length], [plain.length, plain.length]]) {
      expect(await reference.read(start, end)).toEqual(plain.slice(start, end));
    }
    expect(Buffer.from(await reference.read(0, plain.length)).equals(plain)).toBe(true);
    for (const [a, b] of [[-1, 3], [1, 0], [0.1, 1], [0, plain.length + 1]]) {
      await expect(reference.read(a, b)).rejects.toThrow(/range/);
    }
  });

  it("shares simultaneous reads and only loads requested interior blocks", async () => {
    const input = source();
    const ref = await openBgzf(input, index);
    expect(input.read.mock.calls).toEqual([[0, pair(0)], [pair(2), data.length]]);
    input.read.mockClear();
    expect(await ref.read(131000, 131000)).toHaveLength(0);
    const query = () => ref.read(65280, 65290);
    const [a, b] = await Promise.all([query(), query()]);
    a.fill(0);
    expect(b).toEqual(plain.slice(65280, 65290));
    expect(await query()).toEqual(b);
    expect(input.read.mock.calls).toEqual([[pair(0), pair(1)]]);
  });

  it("keeps both 64-bit offsets intact past 4 GiB without visiting intervening blocks", async () => {
    // Simulate the middle of a large reference. Only the first and final
    // blocks are requested, both taken from the real fixture.
    const first = data.slice(0, pair(0));
    const count = 66000;
    const large = new Uint8Array(8 + 16 * count);
    const entries = new DataView(large.buffer);
    entries.setBigUint64(0, BigInt(count), true);
    for (let i = 1; i <= count; i++) {
      entries.setBigUint64(16 * i - 8, BigInt(first.length + (i - 1) * 65280), true);
      entries.setBigUint64(16 * i, BigInt(i * 65280), true);
    }
    const offset = first.length + (count - 1) * 65280;
    const read = vi.fn(async (start: number) => {
      if (start === 0 || start === offset) return first;
      throw new Error("Unexpected read at " + start);
    });
    const ref = await openBgzf({ size: offset + first.length, read }, large);
    expect(ref.size).toBe((count + 1) * 65280);
    expect(await ref.read(ref.size - 5, ref.size)).toEqual(plain.slice(65275, 65280));
    expect(read).toHaveBeenCalledTimes(2);
    await expect(ref.read(0, ref.size)).rejects.toThrow(/range/);
  });

  it("supports a one-block file, with or without the bgzip EOF marker", async () => {
    const first = data.slice(0, pair(0));
    const terminated = new Uint8Array([...first, ...data.slice(-28)]);
    for (const bytes of [first, terminated]) {
      const input = source(bytes);
      const ref = await openBgzf(input, new Uint8Array(8));
      expect(ref.size).toBe(65280);
      expect(await ref.read(65276, 65280)).toEqual(plain.slice(65276, 65280));
      expect(input.read).toHaveBeenCalledOnce();
    }
  });

  it("rejects ordinary gzip, truncation and broken checksums on demand", async () => {
    await expect(openBgzf(source(gzipSync(plain)), new Uint8Array(8))).rejects.toThrow(/bgzip/);
    await expect(openBgzf(source(data.slice(0, -1)), index)).rejects.toThrow(/BGZF/);
    await expect(openBgzf(source(data.slice(0, -30)), index)).rejects.toThrow(/BGZF/);
    const bad = data.slice();
    bad[pair(1) - 8] ^= 1;
    const input = source(bad);
    const ref = await openBgzf(input, index);
    await expect(ref.read(65281, 65282)).rejects.toThrow(/corrupt/);
    bad.set(data);
    expect(await ref.read(65281, 65282)).toEqual(plain.slice(65281, 65282));
  });

  it("rejects bad headers, oversized blocks and invalid .gzi pairs", async () => {
    await expect(openBgzf(source(), index.slice(0, -1))).rejects.toThrow(/gzi/);
    for (const [at, value] of [[0, 1], [8, 0], [8, pair(0) + 1], [16, 65281], [24, 2 ** 35], [32, 65280]]) {
      const bad = index.slice();
      new DataView(bad.buffer).setBigUint64(at, BigInt(value), true);
      await expect(openBgzf(source(), bad)).rejects.toThrow(/BGZF/);
    }
    for (const onDisk of [0, 10, 14, 16, pair(0) - 2, data.length - 8]) {
      const bad = data.slice();
      bad[onDisk] ^= 255;
      await expect(openBgzf(source(bad), index)).rejects.toThrow(/BGZF/);
    }
  });
});
