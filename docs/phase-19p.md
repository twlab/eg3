# Phase 19P — Native BED and BigBed on HPRC paths

The [format table](docs/use-the-browser/apps.md#supported-pangenome-files) and [interval walkthrough](docs/use-the-browser/apps.md#add-bed-or-bigbed-intervals) include a pair of synthetic annotations for the same two tracks as the [19O BigWig example](phase-19o.md).

## Method and limits

- The HPRC v2.1 viewer associates each file with a selected path and checks the versioned donor contig against the assembly catalog. Plain BED is read in full, up to 5 MiB. BigBed uses indexed slices and additionally supplies a contig length to check. Matching names and lengths alone cannot establish how an annotation was generated.
- The viewer reads up to the first six BED fields and uses each feature's outer span. Each donor record is clipped to the native window for drawing. For reverse walks, the display reverses offsets and strand. For reference views, a binary search finds the first potentially intersecting aligned segment for each feature. Intersecting the feature with successive segments preserves breaks at insertions and deletions, even for overlapping or nested records.
- Epigenome shows the native spans, including donor-only sequence. A hover comparison in the reference views uses the same aligned base on each path. Sharing a screen position establishes neither functional equivalence nor a difference in assay signal.
- The drawing packs features into up to six lanes. For a successful query, **Export intervals** includes every overlapping native record, including ones with no aligned bases or no free lane. One row preserves the full donor bounds and strand plus a list of mapped segments within the reference window. Each input allows up to 10,000 overlapping records and projection allows up to 50,000 fragments.

## Reproduction

1. To regenerate the four demo files, run `python3 scripts/pangenome-examples/micb-intervals.py` with pybigtools 0.3.0. The generator uses the donor contigs and lengths from [19O](phase-19o.md). All labels and scores are synthetic.
2. Open MICB at hg38 chr6:31502001-31505200. Load HG00438#1 as BED and HG00438#2 as BigBed. At chr6:31502372 the two Enhancer scores are 850 and 600. The Promoter and Antisense records overlap. Peak-H1 appears only on path 1 by design.
3. Compare **Export intervals** in Linear, Tube, Variants and Epigenome. All four gave identical TSVs with 11 data rows. The one-based interval CM089172.1:31455871-31456180 (Peak-H1) produced one row with three reference pieces, `31503977-31504248,31504249-31504253,31504255-31504284`.
4. To test remote range reads independently, assign the GenArk CAT BigBeds for [HG00438#1](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/GCA_018472595.2/contrib/hprc2annot/catGenes.bb) and [HG00438#2](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/471/515/GCA_018471515.2/contrib/hprc2annot/catGenes.bb). This check returned three transcript spans on each path. Switching from Tube to Linear reused the loaded records. Use **5mC + genes** to inspect the exon structures.
