import { afterEach, expect, it, vi } from "vitest";
import BigSourceWorker from "./BigSourceWorker";
import BigSourceWorkerGmod from "./BigSourceWorkerGmod";
import TwoBitSource from "./TwoBitSource";

vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const nav = [{ chr: "chr1", start: 0, end: 100 }];
const options = { ensemblStyle: false };

it.each(["bigWig", "twoBit"])(
  "does not forward a failed %s URL to any other server",
  async (type) => {
    const url = "https://example.org/track?key=fixture";
    const requests: string[] = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (input: string) => {
      requests.push(input);
      // Some versions of generic-filehandle retry this browser error internally.
      throw new TypeError("Failed to fetch");
    });

    const result = type === "bigWig"
      ? new BigSourceWorkerGmod(url).getData(nav, 1, options)
      : new TwoBitSource(url).getData({ getGenomeIntervals: () => nav });
    await expect(result).rejects.toBeDefined();
    expect(new Set(requests)).toEqual(new Set([url]));
  },
);

it("keeps a failed bigBed URL on the original host for every XHR attempt", async () => {
  const url = "https://example.org/track.bb?key=fixture";
  const requests: string[] = [];
  vi.stubGlobal("XMLHttpRequest", class {
    open(_method: string, input: string) {
      requests.push(input);
      throw new Error("Blocked by CORS");
    }
  });
  await expect(new BigSourceWorker(url).getData(nav, 1, options)).rejects.toBeDefined();
  expect(new Set(requests)).toEqual(new Set([url]));
});

it.each([0, 404])("preserves the bigBed header response status %i", async (status) => {
  vi.stubGlobal("XMLHttpRequest", class {
    status = status;
    readyState = 4;
    onreadystatechange?: () => void;
    open() {}
    overrideMimeType() {}
    setRequestHeader() {}
    send() { this.onreadystatechange?.(); }
  });
  const track = new BigSourceWorker("https://example.org/data.bb?key=fixture", "reload");
  await expect(track.getData(nav, 1, options)).rejects.toThrow(
    status ? "HTTP 404" : "Failed to fetch",
  );
});
