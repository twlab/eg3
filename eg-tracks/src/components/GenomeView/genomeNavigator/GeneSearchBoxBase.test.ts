import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import GeneSearchBoxBase from "./GeneSearchBoxBase";

const file = {
  name: "My genes", type: "refbed", url: "https://example.org/genes.gz",
  options: { searchIndex: "https://example.org/genes.gz.names.tsv.gz" },
};
const api = { name: "refGene", filetype: "geneAnnotation" };

function render(genes: unknown[], simpleMode = false, customGenome = false) {
  return renderToStaticMarkup(createElement(GeneSearchBoxBase, {
    genomeConfig: {
      genome: { getName: () => "demo" },
      navContext: { _featuresForChr: {} },
      annotationTracks: { Genes: genes },
    },
    color: "#222", background: "#fff", onGeneSelected: () => {}, simpleMode, customGenome,
  }));
}

it("replaces an unavailable search with a status and setup link", () => {
  for (const html of [render([]), render([{ ...file, options: {} }]), render([api], false, true)]) {
    expect(html).toContain('role="status"');
    expect(html).toContain("Gene search is unavailable");
    expect(html).toContain("Region search");
    expect(html).toContain('href="https://epgg.github.io/tracks/searchable-refbed#remote"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("<input");
  }
});

it("exposes only supported searches and preserves the compact reference picker", () => {
  expect(render([file])).toContain("My genes");
  expect(render([file])).not.toContain("Reference genes");
  expect(render([api, file])).toContain("Reference genes");
  expect(render([api, file], true)).toContain('aria-label="Gene symbol"');
  expect(render([file], true)).toContain("My genes");
  expect(render([], true)).not.toContain("Region search");
});
