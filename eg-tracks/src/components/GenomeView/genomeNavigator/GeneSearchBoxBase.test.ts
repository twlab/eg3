import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import GenomeSerializer from "../../../genome-hub/GenomeSerializer";
import { geneSearchTabs, type SearchTab } from "../../../geneSearch/sources";
import GeneSearchBox3D from "./GeneSearchBox3D";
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
    expect(html).toContain('href="https://epgg.github.io/tracks/local-tracks"');
    expect(html).toContain('href="https://epgg.github.io/tracks/searchable-refbed#remote"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("<input");
  }
});

it("uses the same annotation order in the main and compact gene pickers", () => {
  expect(render([file])).toContain("My genes");
  expect(render([file])).not.toContain("Reference genes");
  expect(render([api, file])).toContain("Reference genes");
  const compact = render([api, file], true);
  expect(compact).toContain('aria-label="Gene symbol or ID"');
  expect(compact).toContain("Reference genes");
  expect(compact.indexOf("My genes")).toBeLessThan(compact.indexOf("Reference genes"));
  expect(render([api], true)).toContain('aria-label="Gene symbol"');
  expect(render([file], true)).toContain("My genes");
  expect(render([], true)).not.toContain("Region search");
});

it("uses the supplied 3D sources for both the picker and file uploads, even when empty", () => {
  const genomeConfig = GenomeSerializer.deserialize({
    name: "hg19", id: "hg19", chromosomes: [{ name: "chr1", length: 1000 }],
    annotationTracks: { Genes: [api] },
  });
  const viewer = (tabs: SearchTab[]) => renderToStaticMarkup(createElement(GeneSearchBox3D, {
    genomeConfig, tabs, color: "#222", background: "#fff", labelStyle: "shape",
    setGeneCallback: () => {}, onAddFile: () => true,
  }));
  const indexed = viewer(geneSearchTabs({ Genes: [file] }, [], "hg19"));
  expect(indexed).toContain('aria-label="Gene source"');
  expect(indexed).toContain("Uses My genes");
  expect(indexed).not.toContain("Reference genes");
  const coordinates = viewer([]);
  expect(coordinates).toContain("Coordinates only");
  expect(coordinates).toContain('type="file"');
  expect(coordinates).not.toContain('type="search"');
  expect(coordinates).not.toContain("Reference genes");
});
