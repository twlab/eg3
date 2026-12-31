# Phase 19O — Custom BigWigs on HPRC paths

The [file table](docs/use-the-browser/apps.md#supported-pangenome-files) distinguishes graph databases, indexes, user signals, built-in assays and exports. The [walkthrough](docs/use-the-browser/apps.md#add-a-custom-bigwig) includes two synthetic donor tracks.

## Assumptions and limits

- The HPRC v2.1 preset identifies the graph and its matching catalog. A file belongs to a selected sample and phase. A path needs a single complete mapping up to 150 kb and a matching Release 2 assembly. An arbitrary graph name alone cannot establish this correspondence.
- A BigWig header must contain exactly one match for the full path name or the versioned accession and the expected contig length. This check detects mismatches but cannot verify how the provider aligned or normalized the signal.
- Local file slices and anonymous HTTPS ranges supply original scores. A rejected range, failed assembly lookup or invalid file never supplies a zero. The active graph holds file handles and URLs in memory. Export explicitly includes the label and native values, with the source recorded as “Custom BigWig”.
- The [19N projection](phase-19n.md) handles both built-in and custom signals. Each newly added pair has its own scale. A negative value on either visible path puts zero at the center for both. Signs carry the meaning assigned by the data provider. They need not encode strand.

## Reproduction

1. Run `python3 scripts/pangenome-examples/micb-signals.py` with pyBigWig 0.3.24 to regenerate the two small example files. The native chromosome lengths come from GenArk for [HG00438#1](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/GCA_018472595.2/GCA_018472595.2.chrom.sizes.txt) and [HG00438#2](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/471/515/GCA_018471515.2/GCA_018471515.2.chrom.sizes.txt).
2. Follow the guide at hg38 chr6:31502001-31505200. In Tube at chr6:31502372, the first synthetic score is 8.5 at CM089172.1:31454266. The second is −5.25 at CM089191.1:31430911. Export gives seven clipped intervals per path. Assigning file 2 to path 1 should report a contig mismatch.
3. For an independent check of the input workflow, enter the [HG00438 ONT BigWig](https://hprc-epigenome.s3.us-east-2.amazonaws.com/samples/HG00438/fiberseq.ONT.all.percent.accessible.bw) for both paths and enable **ONT Fiber-seq**. Compare native start, end, score and status in the TSV for each path. In the live test all 320 and 352 intervals respectively matched. Both routes use the same underlying BigWig library and source file, so this tests consistency of the import paths.
