# Phase 19N — Accessibility and RNA on two HPRC paths

The [illustrated guide](docs/use-the-browser/apps.md#compare-fiber-seq-accessibility-and-kinnex-rna) walks through **Examples → MICB signals**. The [linked coordinates from 19M](phase-19m.md) let a reader compare the two native measurements corresponding to a single GRCh38 position. The native view also shows measurements within insertions.

## Data and mapping

The HPRC v2.1 preset reads the [epigenome manifest](https://epigenome.humanpangenome.org/data/tracks.tsv) on demand. For each selected assay and path, EG3 checks for a unique matching file, a complete donor mapping up to 150 kb and a matching Release 2 assembly in the catalog. The [public BigWig files](https://registry.opendata.aws/hprc-epigenome/) must contain the exact sample, haplotype and versioned contig name with the expected sequence length. This matters for Fiber-seq files containing both phases.

EG3 uses byte ranges to read original intervals and clips them to the donor window. It rejects summaries, invalid values, overlapping intervals and accessibility outside 0–100%. A failed read can be retried. A verified file with no records, an unavailable file and a measured zero have distinct states.

Linear, Tube and Variants intersect ordered, half-open signal intervals with one-to-one segments of the path alignment. For reverse paths, a native interval `[a, b)` becomes `[end − b, end − a)` in path offsets. Kinnex scores retain the native strand sign. The projection leaves gaps where no corresponding base exists. Epigenome uses the complete oriented donor interval. Changing between these views reuses the same measurements.

Each assay shares a scale across both paths. The scale rounds the largest absolute score up at two significant digits, with a limit of one for a flat zero. Each display bin averages the scores weighted by the number of covered bases. Missing bases contribute no weight. Hover reads individual scores. **Export signals** writes the clipped native intervals once, including inserted sequence, using one-based inclusive coordinates. The reference columns describe the query window. The source URL and graph hash identify the inputs.

## Reproduction check

1. In hg38 open HPRC v2.1 and choose **MICB signals**. The example opens chr6:31493001-31513000 with HG00438#1 and HG00438#2, ONT Fiber-seq and Kinnex. Switch between the four views and export the original intervals.
2. Narrow the reference to chr6:31502001-31505200. The live check gave the following results. Counts refer to BigWig intervals, not molecules.

| Path | Native interval | ONT intervals | Measured zeros | Peak accessibility | Kinnex intervals (+ / −) |
| --- | --- | ---: | ---: | ---: | ---: |
| HG00438#1 | CM089172.1:31453895-31457092 | 320 | 284 | 12.5% | 0 / 2 |
| HG00438#2 | CM089191.1:31430540-31433741 | 352 | 313 | 14.2857% | 0 / 1 |

3. Hover at GRCh38 chr6:31504721. The corresponding minus-strand scores were −0.5987 at donor base 31,456,613 and −2.389 at 31,433,262. The negative sign indicates the native strand. These are the published scores without conversion to read counts or TPM.
4. Return to the 20 kb example. PacBio Fiber-seq was unavailable for HG00438. Selecting HG01258#1 and HG01258#2 yielded 5,309 PacBio intervals across the two paths.

The manifest and signals may change upstream. These checks establish coordinate and display behavior. Comparing the heights alone cannot establish allele-specific regulation.
