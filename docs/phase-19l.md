# Cohort methylation on shared HPRC walks

The [illustrated workflow](docs/use-the-browser/apps.md#compare-methylation-across-a-graph-walk) extends the [two-path comparison](phase-19k.md). The HPRC v2.1 preset uses the existing graph, path index and public HPRC assembly catalog. No new server, assay index or background download is needed.

## What aligns a column

- Walk support counts the same unambiguous sample and phase traversals as before. The reader reports steps in native order with the fragment offset already included. Keep the interval between the two flanking nodes only if the sum of the native step lengths agrees with the reported end. Missing placement leaves support intact.
- Group traversals by their entire ordered, oriented interior node list. Normalize the orientation to the reference flanks. Identify an internal CG by the oriented node and traversal offset of **each** base, including pairs spanning internal node junctions. Neither base may be in a flank. Separate nodes spelling the same DNA stay separate.
- Order the union of these pairs by their precedence along the walks, including GRCh38. Columns are ordinal. Independent branches can admit several valid orders. The matrix declines repeated pairs within a walk, contradictory orders and more than 256 columns. The walk table remains available. Select a shorter interval to retry.
- For a zero-based walk C offset j and native interval [s, e), the forward native C is s + j on a forward traversal and e − 2 − j on a reverse traversal. A position on GRCh38 appears only for a pair on the reference walk. The graph and catalog checks establish coordinate and track identity. EG3 does not fetch another copy of the donor sequence to realign each row.
- The assay loader checks sample and phase, versioned contig, native interval up to 150 kb, catalog membership, assembly identity, declared ONT track and PanSN BigWig header with matching sequence length. It requests the original single-base records. Invalid or duplicate calls fail that read. No CAT gene tracks are requested by the matrix.

## Scope of a load

Opening the matrix uses the counted graph. No donor data loads until requested here. All walks initially show representatives, selected haplotypes and any requested rows with results. The preview prioritizes eligible selected rows and then takes up to four per group per pass, in displayed group order and sample order within each group. This deterministic preview is for inspection. No random sampling, imputation or pooling occurs. An insertion's direct edge or any walk with no internal CG skips the signal query.

At most three workers read donor profiles within a batch. A 60 s timer aborts stalled signal reads. Shared catalog lookups can finish independently. Cancelling prevents later steps and discards late responses. Each cell is measured, missing, absent, unloaded, unavailable or in error. An OK file can have no calls. Counts refer to paths, including both phases for some samples.

## Reproduction checks

- At GRCh38 chr17:249,677–250,493, 460 paths in 41 walks give 66 distinct graph pairs. The selected HG01496#1 and NA18522#1 each have 39 interior CpGs. Their shared pair 79866794+:6/79866794+:7 is at walk C 581 and GRCh38 C 250,331. The checked native values are 84.21% and 70.37% respectively. The graph also includes both HG002 paths with unversioned chr17 contigs, which remain in the counts without signal lookup.
- At the boundary after chr6 base 31,498,631, 32 of 462 paths follow the exact 178 bp insertion, 65 traverse other insertions and 365 use the direct edge. The 32-path export yielded 433 measurements including 188 zeros, and 47 missing calls across 480 cells in the checked tracks. These are descriptive observations from this release. The files can change, and the percentage track provides no read depths.
- The local HPRC replay in [hprc.mjs](../scripts/benchmarks/hprc.mjs) exercises the no-catalog case on the real graph via the preset flag. Unit tests cover reverse traversals, junctions, unavailable mappings, failures, cancellation and explicit export states.
