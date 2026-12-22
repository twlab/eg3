import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";

const source = new URL("../../docs/static/downloads/local/", import.meta.url);
const project = new URL("../../docs/docs/use-the-browser/img/demo-genes.eg3.zip", import.meta.url);
export const download = new URL("eg3-custom-genome-example.zip", source);

const readme = `WashU Epigenome Browser | Custom genome example

Extract eg3-custom-genome-example.zip once. Keep demo-genes.eg3.zip intact.
The example uses synthetic data. Open EG3 on your site or a local mirror.

Rebuild from the source files
1. Choose Add custom genome > FASTA or sizes.
2. Select example.fa and example.gtf together. Use an unused assembly ID.
3. Check for two transcripts at one locus. Click Start at DEMO1, then Save and open.
4. To repeat with a supplied index and GFF3, use a fresh ID and select
   example.fa, example.fa.fai and example.gff3 together.

Open the prepared project
Choose Add custom genome > Open project > Choose project ZIP. Select
demo-genes.eg3.zip. Check for DNA included and click Open project.

Expected results for either path
- ctgA contains 120 bases and ctgB contains 80.
- At ctgA:11-85, choose Apps > Fetch Sequence > Fetch. Expect 75 bases.

>ctgA:11-85
gtcaGTTACAGGCTGATTCGACTGATCGTAACGTGCTAACgtcaGTTACAGGCTGATTCGACTGATCGTAACGTG

- Close the sequence panel. Click the coordinates, search for DEMO1 and
  select the result. DEMO_T1 has three exons. DEMO_T2 skips the middle
  exon at ctgA:36-47 and has two exons. The gene ID is DEMO_G1.

To save your own copy, start at ctgA:11-85. Choose Tracks > Save Genome
Project > Local project, check Include local FASTA in the ZIP and click
Download project ZIP. Reopen it as above and compare the same results.
`;

export function buildExample() {
  const entries = { "README.txt": strToU8(readme) };
  for (const file of ["example.fa", "example.fa.fai", "example.gtf", "example.gff3"]) {
    // Keep the byte offsets in the bundled FASTA index valid on CRLF checkouts.
    entries[file] = strToU8(readFileSync(new URL(file, source), "utf8").replaceAll("\r\n", "\n"));
  }
  entries["demo-genes.eg3.zip"] = readFileSync(project);
  // ZIP stores local calendar fields, so use a fixed local time on every host.
  return zipSync(entries, { mtime: new Date(2000, 0, 1) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(download, buildExample());
}
