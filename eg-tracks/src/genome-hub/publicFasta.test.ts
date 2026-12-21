import { describe, expect, it } from "vitest";
import { validateGenomeData } from "./genome-schema";
import { parsePublicFasta } from "./publicFasta";

const genome = { id: "test", chromosomes: [{ name: "unit", length: 50 }], defaultRegion: "unit:1-50" };
const url = "https://data.example.org/GCA_000001405.29/GRCh38%20primary.fa.gz";

describe("public FASTA references in custom genomes", () => {
  it("keeps only the supplied public addresses, including custom indexes on other hosts", () => {
    const source = { url, fai: "s3://lab.example/refs/ref.fa.gz.fai", gzi: "https://idx.example.org/ref.gzi" };
    const parsed = parsePublicFasta(source);
    expect(parsed).toEqual(source);
    expect(parsed).not.toBe(source);
    expect(parsePublicFasta({ url, fai: undefined, gzi: undefined })).toStrictEqual({ url });
    expect(validateGenomeData({ ...genome, publicFasta: source }).valid).toBe(true);
    expect(validateGenomeData({ ...genome, publicFasta: { url: "s3://lab-dev/refs/HG002#1.fa" } }).valid).toBe(false);
    expect(validateGenomeData({ ...genome, publicFasta: { url: "s3://lab-dev/refs/HG002%231.fa" } }).valid).toBe(true);
  });

  it.each([
    "https://data.example.org/x.fa?X-Amz-Signature=secret", "https://data.example.org/ref#secret",
    "s3://bucket/key?secret", "https://user:secret@ref.example.org/ref", "https://@ref.example.org/ref",
    "https://ref.example.org/my file", "https://ref.example.org/file\n", "https://ref.example.org/a\\b",
    "https://localhost/ref", "https://local.lab.internal/ref", "https://device.local/ref", "https://intranet/ref",
    "https://192.168.0.1/ref", "https://127.1/ref", "https://[::1]/ref", "https://0x7f000001/ref",
    "https://example.org/", "https:///example.org/ref", "https://ref.example.org:invalid/ref",
    "https://.example.org/ref", "https://broken-.example.org/ref", "https://broken..example.org/ref",
    "s3://bucket", "s3://a..b/key", "s3://bucket:443/key", "s3://192.168.0.1/key",
    "http://ref.example.org/ref", "file:///tmp/ref", "data:text/plain,AA", "/ref", "", false, null, 5,
  ])("rejects an unsafe address in any of the three fields (%s)", value => {
    for (const key of ["url", "fai", "gzi"]) {
      const publicFasta = { url, [key]: value };
      expect(() => parsePublicFasta(publicFasta)).toThrow(/public HTTPS/);
      expect(validateGenomeData({ ...genome, publicFasta }).valid).toBe(false);
    }
  });

  it("blocks extra fields even when the upload dialog ignores additionalProperties errors", () => {
    const publicFasta = { url, token: "secret" };
    const result = validateGenomeData([genome, { ...genome, extra: true, publicFasta }]);
    expect(result.errors).toContainEqual(expect.objectContaining({ instancePath: "[1]/publicFasta", keyword: "publicFasta" }));
    expect(() => parsePublicFasta(publicFasta)).toThrow(/only fai and gzi/);
  });

  it("rejects malformed references and keeps private addresses out of error messages", () => {
    for (const value of [url, null, [], {}, { fai: url }, { url, token: undefined }]) {
      expect(() => parsePublicFasta(value)).toThrow();
    }
    const result = validateGenomeData({ ...genome, publicFasta: { url, fai: url + "?token=secret" } });
    expect(result.errors).toContainEqual(expect.objectContaining({ keyword: "publicFasta", message: expect.stringMatching(/\.fai/) }));
    expect(JSON.stringify(result.errors)).not.toContain("secret");
  });
});
