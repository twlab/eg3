# Reproduce the yeast and fly examples

The [guide](../../docs/docs/use-the-browser/real-genomes.md) pairs two questions with real data. Each example has a ready-to-open project ZIP and an input ZIP for rebuilding the project. The guide hosts the ZIPs. The standalone Browser and mirrors reuse the project ZIPs directly from the guide. The Browser fetches one only when a visitor selects it under **Try a project**. Embedded viewers omit the start-page examples.

| Ensembl release 115 data | Sequences | Bases | Loci | Transcripts | Search |
| --- | ---: | ---: | ---: | ---: | --- |
| *S. cerevisiae* R64-1-1, SGD | 17 | 12,157,105 | 7,127 | 7,127 | `YBR020W` → GAL1 |
| *D. melanogaster* BDGP6.54, FlyBase chromosome 4 | 1 | 1,348,131 | 684 | 915 | `FBgn0005558` → ey |

## Rebuild and check

From the repository root with Node 22.12+ and Yarn Classic, run the following commands. After installing dependencies, the example build and checks use local files.

```sh
yarn install --frozen-lockfile
node scripts/genome-examples/build.mjs
node --test scripts/genome-examples/data.test.mjs
yarn package:browser
node scripts/genome-examples/check-browser.mjs --screenshots /tmp/eg3-examples
```

The Chrome check uses an installed Chrome or the executable specified by `CHROME_PATH`. Omit `--screenshots` to skip captures. Inspect the resulting images before replacing the two used in the guide.

Find the four ZIPs and `manifest.json` in `docs/static/downloads/genomes/`. The manifest records data sources, SHA-256 checksums, archive sizes and expected results. The input ZIPs contain uncompressed FASTA and GTF, instructions and source metadata. Open `*.eg3.zip` intact in the Browser.

Both [guide builds](../../docs/README.md) regenerate the downloads. Run `node scripts/genome-examples/check-guide.mjs` after either build. It tests download availability and the opening intervals and bases in the interactive viewer when the packaged project reader is present.

## Source data

[Ensembl release 115](https://ftp.ensembl.org/pub/release-115/) supplies the reference FASTA and GTF archives. [examples.json](./examples.json) pins the four URLs, assembly accessions, original archive checksums and uncompressed input checksums. Yeast includes both original archives. For fruit fly, we retain just the whole FASTA record named `4`, the GTF header and every row on `4`, with the native sequence name and coordinates.

To reproduce the checked-in inputs, download all four original archives into one directory, keeping their filenames. Run `node scripts/genome-examples/build.mjs --prepare /path/to/archives`. This verifies both sets of hashes and writes the compressed inputs to `scripts/genome-examples/sources/`. Regular builds never contact Ensembl. For a new release, use distinct example IDs, check the loci and transcript structures against the new source, and update the guide and tests together. Keep the [picker labels, download sizes and search IDs](../../eg-browser/src/lib/genomeProject/examples.ts) in sync. The worker limits each example download to 16 MiB and checks the assembly ID, DNA and gene tracks before showing the review. Local project ZIPs retain their separate 256 MiB limit.

## Validation and interpretation

We indexed each FASTA and converted its annotation to a coordinate-indexed refBed track with a separate gene name index using the Browser's own project tools. An independent reader parsed the original GTF rows in one-based inclusive coordinates. After converting refBed starts back to one-based coordinates, we compared transcript identifiers, gene identifiers and symbols, strands, transcript bounds, exon intervals and coding spans including stop codons. We checked the membership and bounds of each name-index entry and compared the archived reference bytes with the source FASTA.

Across these two examples, all 8,042 transcripts and 11,240 exon intervals matched (7,507 in yeast and 3,733 in fly, counting each transcript separately). The annotated GAL10 and GAL1 transcripts on yeast chromosome II have a 668-base gap. Fly transcripts FBtr0089236 and FBtr0100396 have the same outer bounds. The latter includes one additional 180-base exon at `4:707492-707671`.

In Chrome, separate browser contexts open each example from the start page, import its project ZIP and rebuild it from FASTA and GTF. The start-page test serves the selected ZIP from the offline build. With external requests blocked, all six paths must display the opening locus and return the expected transcript IDs and a specified 40-base sequence. These checks establish agreement with the two input annotations. They do not measure speed or assess the biological accuracy of the annotations.
