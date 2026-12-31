# Phase 19R — Exporting pangenome comparisons

The [guide](docs/use-the-browser/apps.md#export-a-pangenome-figure) walks through a MICB example. Figure export is part of the Full browser's on-demand Pangenome panel. It works with local graphs, remote graphs and built-in examples. Linear, Tube and Variants export the reference projection. Epigenome exports native profiles.

## Methods

The browser takes a snapshot when the user opens the export dialog. It reads the marked plot rows in display order, including rows outside the scroll viewport. For each row it reconstructs the displayed SVG primitives, resolves inherited stroke and fill colors, and places them on a fixed 1,000-unit plotting axis. It adds the one-based inclusive reference interval, path names, orientation, donor ranges, track scales and legend as editable vector elements. The SVG description records the source graph hash when available. The browser rasterizes that same SVG locally at the selected scale for PNG. Limits are 32 megapixels and 16,384 pixels per side.

Linear, Tube and Variants use the same reference coordinates across tracks. With paired overlays, Tube keeps each donor's assays on its side of the curve. Epigenome preserves each donor's axis and the ribbons connecting it to the reference. The same horizontal fraction of two native plots need not correspond to homologous bases.

The figure keeps the current signal binning, interval packing and hidden-feature counts. Width, theme, selected tracks and upstream file versions can therefore affect appearance. An absent source or empty interval is labeled. Loading, read errors and projection errors prevent export until resolved or hidden. Reopening the dialog takes a new snapshot.

The exporter does not read new genomic data or send measurements to a rendering service. Only supported vectors and text are copied. Buttons, hover details, file locations and source links are excluded. Visible labels and plotted values may still be sensitive. For reproduction, retain the source versions, [comparison link](phase-19q.md), applicable TSVs and original SVG together.

## Reproduction checks

| Comparison | Checks |
| --- | --- |
| MICB, hg38 chr6:31493001-31513000, HG00438#1 and HG00438#2 | Choose **Examples → MICB signals**, enable **5mC + genes**, then compare Tube and Epigenome. Check ONT methylation, CAT models, Fiber-seq and native-strand Kinnex RNA. The projected count of donor-only CpGs belongs to its own donor. |
| hg38 chr17:249489-250512, HG01496#1 and NA18522#1 | Choose **Examples → chr17 shared path**, then Variants and Epigenome. The reference view shows the deletion and interrupted CAT model. The native view connects the corresponding shorter interval to the reference. |
| MICB, hg38 chr6:31502001-31505200 | Reopen the [paired CAT spans](phase-19q.md#reproduction-check) and allow the two BigBeds. Compare the labels with the [local BED, BigBed](phase-19p.md) and [signed BigWig](phase-19o.md) examples in separate runs. The local teaching files contain synthetic values. |

The [offline browser regression](../scripts/check-pangenome.mjs) checks the source path geometry, donor labels, reference position, absence of active content and external references, the PNG signature and exact 3× dimensions. It also checks the missing-catalog case in Tube. The live examples above exercise rendering and coordinate labeling. They do not establish the biological significance of the observed differences.
