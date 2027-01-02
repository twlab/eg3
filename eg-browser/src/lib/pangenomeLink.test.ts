import { afterEach, expect, it, vi } from "vitest";
import { capturePangenomeLink, takePangenomeLink } from "./pangenomeLink";

afterEach(() => { takePangenomeLink(); vi.unstubAllGlobals(); });

function receive(query: string, payload: string) {
  const location = new URL("https://example.org/browser/?" + query + "#pangenome=" + payload);
  const replaceState = vi.fn();
  vi.stubGlobal("window", { location, history: { state: {}, replaceState } });
  capturePangenomeLink();
  expect(replaceState).toHaveBeenCalledWith({}, "", location.pathname + location.search);
  return takePangenomeLink();
}

it("consumes a v2 attachment only once with its snapshot", () => {
  expect(receive("blob=abc", "2.attachment")).toBe("2.attachment");
  expect(takePangenomeLink()).toBeUndefined();
  expect(receive("blob=abc", "1.legacy")).toBeUndefined();
});

it.each(["blob=", "blob=one&blob=two", "blob=abc&hub=other", "blob=abc&genome=hg38",
  "sessionFile=abc", "bundleId=other", "genome=hg38&position=chr6:1-10&blob=abc"])(
  "discards external sources with ambiguous or unsupported queries (%s)", query => {
    expect(receive(query, "2.attachment")).toBeUndefined();
  },
);
