import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BrowserSession } from "@/lib/redux/slices/browserSlice";
import { shareableView } from "@/lib/shareableView";
import SharePreview, { ShareTrackList } from "./SharePreview";

const signed = "https://example.org/private.bw?token=secret";
const remote = { id: 1, name: "Signal", options: { label: "Edited label" }, url: signed };
const local = { id: 1, name: "Signal", files: [{}, {}] };

function sessionWith(tracks: object[], extra: object = {}) {
  return { genomeId: "hg38", tracks, ...extra } as BrowserSession;
}

function summary(session: BrowserSession, online = false) {
  return renderToStaticMarkup(<SharePreview session={session} view={shareableView(session)} online={online} />);
}

function list(session: BrowserSession) {
  return renderToStaticMarkup(<ShareTrackList tracks={session.tracks} portable={shareableView(session).tracks} />);
}

it("describes the exact current link and next save without mounting rows or modifying the view", () => {
  const session = sessionWith([
    remote, local, { name: "Local", fileObj: new File(["secret"], "private.bw") },
    { name: "Group", tracks: [remote, { tracks: [local] }] },
    { name: "Group", tracks: [remote] },
  ]);
  const before = JSON.stringify(shareableView(session));
  for (const online of [true, false]) {
    const html = summary(session, online);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain(online ? "Track preview for next save" : "Anyone with the link");
    expect(html).toContain("2 included · 3 omitted");
    expect(html).toContain("Tracks that use local files are omitted.");
    expect(html).not.toMatch(/<li|private.bw|secret|Edited label/);
  }
  const rows = list(session);
  expect([...rows.matchAll(/data-status="(\w+)"/g)].map(match => match[1]))
    .toEqual(["included", "omitted", "omitted", "omitted", "included"]);
  expect(rows).toContain("Edited label");
  expect(rows).toContain("Local file in group");
  expect(rows).not.toMatch(/secret|private.bw/);
  expect(JSON.stringify(shareableView(session))).toBe(before);
});

it("never uses a source URL, local path or file object as a fallback label", () => {
  const html = list(sessionWith([
    { name: signed, label: "Track " + signed, url: signed },
    { label: "blob:private", name: "/Users/me/private.bw", fileObj: { name: "secret" } },
    { label: "C:\\private.bw", options: { label: "data:text/plain,secret" }, name: "Public label" },
    { name: "relative/private", url: "relative/private" },
    { name: "signal.bw#access_token=secret", url: "https://example.org/signal.bw#access_token=secret" },
    { name: "H3K27ac / H3K4me3" },
    { name: "local /private/sample.bw" },
  ]));
  expect(html).not.toMatch(/private|secret|example.org/);
  expect(html).toContain("H3K27ac / H3K4me3");
  for (const name of ["Track 1", "Track 2", "Public label", "Track 4", "Track 5"]) expect(html).toContain(name);
});

it("shows exact totals and limits the first batch of a large list", () => {
  const session = sessionWith(Array.from({ length: 2000 }, () => remote));
  expect(summary(session)).toContain("2000 included · 0 omitted");
  const html = list(session);
  expect(html.match(/<li /g)).toHaveLength(50);
  expect(html).toContain("1950 remaining");
  expect(summary(sessionWith([]))).toContain("0 included · 0 omitted");
});

it("reports only eligible built-in comparisons and explains withheld sources and custom genomes", () => {
  const pangenome = {
    graph: "hprc-2.1", assembly: "hg38", position: "chr6:31502001-31505200",
    lanes: ["HG00438#2", "HG00438#1"], mode: "tube", layers: ["rna", "ont"], overlay: true,
  };
  const html = summary(sessionWith([], { pangenome }), true);
  expect(html).toContain("selected haplotypes are included");
  expect(html).toContain("signal URLs are omitted");
  expect(summary(sessionWith([], { pangenome, selectedRegionSet: {} }))).toContain("omitted in Region Set view");
  const custom = summary(sessionWith([], { customGenome: true, pangenome: { ...pangenome, url: signed } }), true);
  expect(custom).toContain("install the same custom genome");
  expect(custom).toContain("comparison is omitted");
  expect(custom).not.toMatch(/secret|haplotypes are included/);
});
