import { expect, it } from "vitest";
import { assemblyBrowserLink, parseAssemblyLink } from "./assemblyLink";

it("keeps a mirror’s path and omits the previous view and session fragment", () => {
  const source = "https://data.example.org/test%20one/v1.json";
  const url = new URL(assemblyBrowserLink(source, "https://reader:private@example.org/mirror/browser/?genome=hg38#session=private"));
  expect(url.href).toBe("https://example.org/mirror/browser/?genomeUrl=" + encodeURIComponent(source));
  expect(parseAssemblyLink(url.searchParams)).toEqual({ url: source });
  url.searchParams.set("position", "chr1:1,000-2,000");
  expect(parseAssemblyLink(url.searchParams)).toEqual({ url: source, position: "chr1:1,000-2,000" });
});

it("ignores existing entry points and rejects ambiguous combinations without echoing the URL", () => {
  expect(parseAssemblyLink(new URLSearchParams("?genome=hg38"))).toBeUndefined();
  for (const extra of ["genomeUrl=second", "position=a&position=b", "genome=hg38", "sessionFile=x", "hub=x", "blob=x"]) {
    const result = parseAssemblyLink(new URLSearchParams("?genomeUrl=private&" + extra));
    expect(result).toHaveProperty("error");
    expect(JSON.stringify(result)).not.toContain("private");
  }
});
