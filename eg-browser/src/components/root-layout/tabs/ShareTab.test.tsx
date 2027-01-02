import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ShareTab from "./ShareTab";

const state = vi.hoisted(() => ({
  session: { genomeId: "hg38", tracks: [] as object[], viewRegion: "chr1:10-20", customGenome: false },
  shortLink: "https://tiny.one/eg3-test",
  storedUrl: "",
  tab: "qr",
  siteConfig: { tinyUrl: true },
}));

vi.mock("@/lib/siteConfig", () => ({ siteConfig: state.siteConfig }));
vi.mock("@/lib/redux/hooks", () => ({
  useAppSelector: (read: () => unknown) => read(),
  useAppDispatch: () => vi.fn(),
}));
vi.mock("@/lib/redux/slices/browserSlice", () => ({
  selectCurrentSession: () => state.session,
}));
vi.mock("@/lib/redux/slices/utilitySlice", () => ({
  selectShortLink: () => state.shortLink,
  selectFullUrlForShortLink: () => state.storedUrl,
  setShortLink: vi.fn(),
}));
vi.mock("@/components/ui/tab-view/TabView", () => ({
  default: ({ tabs }: { tabs: { value: string; component: ReactNode }[] }) =>
    tabs.find((item) => item.value === state.tab)?.component,
}));

function render(tab = "qr") {
  state.tab = tab;
  return renderToStaticMarkup(<ShareTab />);
}

beforeEach(() => {
  state.storedUrl = "";
  state.siteConfig.tinyUrl = true;
  state.session = { genomeId: "hg38", tracks: [], viewRegion: "chr1:10-20", customGenome: false };
  vi.stubGlobal("window", { location: new URL("https://mirror.example/browser/") });
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => vi.unstubAllGlobals());

it("offers custom genome exports only when applicable and keeps local data out of the link", () => {
  const genome = { id: "demo", name: "demo", chromosomes: [{ name: "chr1", length: 100 }] };
  const files = ["", ".tbi", ".names.tsv.gz"].map(ext => new File(["example"], "local.gz" + ext));
  const track = { type: "refbed", name: "Private genes", fileObj: files[0], files };
  state.session.tracks = [track];
  expect(render("url")).not.toContain("Export for web hosting");
  state.session.customGenome = true;
  state.session.genomeId = genome.id;
  const panel = () => renderToStaticMarkup(<ShareTab genome={genome} />);
  const html = panel();
  expect(html).toContain("Save project ZIP");
  expect(html).toContain("Export for web hosting");
  expect(html).toContain("Tracks that use local files are omitted.");
  const url = new URL(html.match(/value="(https:[^"]+\?blob=[^"]+)"/)![1]);
  const blob = url.searchParams.get("blob")!.replace(/\./g, "+").replace(/_/g, "/").replace(/-/g, "=");
  expect(JSON.parse(atob(blob)).tracks).toEqual([]);

  for (const unsupported of [
    { ...track, genome: "other" },
    { ...track, fileObj: {}, files: [{}, {}, {}] },
    { type: "refbed", url: "https://example.org/remote.gz" },
  ]) {
    state.session.tracks = [unsupported];
    expect(panel()).not.toContain("Save project ZIP");
    expect(panel()).toContain("Export for web hosting");
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("previews the same tracks before copying or shortening any link format", () => {
  state.session.tracks = [{ name: "Ruler" }, { name: "Local", fileObj: {} }];
  for (const tab of ["url", "embed", "qr"]) {
    const html = render(tab);
    expect(html).toContain("1 included · 1 omitted");
    expect(html).toContain("Tracks that use local files are omitted.");
    expect(html.match(/Track preview/g)).toHaveLength(1);
    const next = tab === "url" ? "Create TinyURL" : tab === "embed" ? "Embed code" : "Create QR code";
    expect(html.indexOf("Track preview")).toBeLessThan(html.indexOf(next));
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("only encodes a TinyURL for the exact current view", () => {
  const before = render();
  expect(before).toContain("Create QR code");
  expect(before).not.toContain("<svg");
  expect(fetch).not.toHaveBeenCalled();

  const link = render("url").match(/value="(https:[^"]+\?blob=[^"]+)"/)?.[1];
  expect(link).toBeTruthy();
  state.storedUrl = link!;
  const qr = render();
  const expected = renderToStaticMarkup(
    <QRCodeSVG value={state.shortLink} marginSize={4} level="M" />,
  );
  // Compare the actual QR modules, independently of size and styling.
  const modules = expected.match(/<path[^>]+fill="#000000"[^>]*>/)?.[0];
  expect(modules).toBeTruthy();
  expect(qr).toContain(modules);
  expect(qr).not.toContain("?blob=");

  state.session.viewRegion = "chr1:100-200";
  expect(render()).not.toContain("<svg");
  expect(render()).not.toContain(state.shortLink);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps full-link sharing available without generating a dense QR on local mirrors", () => {
  for (const tinyUrl of [false, true]) {
    state.siteConfig.tinyUrl = tinyUrl;
    if (tinyUrl) vi.stubGlobal("window", { location: new URL("http://eg3.localhost:5175/browser/") });
    const qr = render();
    expect(qr).not.toContain("<svg");
    expect(qr).not.toContain("Create QR code");
    expect(render("url")).toContain("?blob=");
  }
  expect(fetch).not.toHaveBeenCalled();
});
