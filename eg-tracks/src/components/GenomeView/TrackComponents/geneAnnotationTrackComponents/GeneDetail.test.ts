import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Gene from "../../../../models/Gene";
import GeneDetail from "./GeneDetail";

function popup(description: string, id = "NM_001126116", dark = false) {
  const gene = new Gene({
    name: "TP53", id, chrom: "chr17", txStart: 7668401, txEnd: 7675493, strand: "-",
    cdsStart: 7669600, cdsEnd: 7674900, exonStarts: "7668401,7674700", exonEnds: "7669800,7675493",
    description,
  });
  return renderToStaticMarkup(createElement(GeneDetail, { gene, dark, onClose: () => {}, onShow3d: () => {} }));
}

it("shows one-based coordinates, transcript, strand, diagram and description for the clicked isoform", () => {
  const html = popup("tumor protein p53, transcript variant 6");
  expect(html).toContain("chr17:7668402-7675493");
  expect(html).toContain("7,092 bp");
  expect(html).toContain("Reverse strand");
  expect(html).toContain("variant 6");
  expect(html).toContain("gene-structure");
  expect(html).toContain("https://www.ncbi.nlm.nih.gov/gene/?term=NM_001126116");
  expect(html).toContain("Show in 3D");
  expect(html).not.toContain("<details");
});

it("keeps MANE identifiers and safely renders nested refBed fields as text", () => {
  const html = popup(JSON.stringify({
    description: "tumor protein p53", maneStat: "MANE Select", "NCBI gene": "GeneID:7157",
    "NCBI protein": "NP_000537.3", "Ensembl gene": "ENSG00000141510.19", custom: { text: "<b>label</b>" },
  }), "ENST00000269305.9", true);
  expect(html).toContain("MANE Select");
  expect(html).toContain("https://www.ncbi.nlm.nih.gov/gene/7157");
  expect(html).toContain("https://www.ncbi.nlm.nih.gov/protein/NP_000537.3");
  expect(html).toContain("https://www.ensembl.org/Multi/Search/Results?q=ENSG00000141510.19");
  expect(html).toContain("&lt;b&gt;label&lt;/b&gt;");
  expect(html).toContain('data-dark="true"');
});
