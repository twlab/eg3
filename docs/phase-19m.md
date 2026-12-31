# Linked navigation in the pangenome panel

The [illustrated guide](docs/use-the-browser/apps.md#navigate-from-either-view) shows how to explore the MICB example. Linear, Tube and Variants share the main browser’s reference axis. The horizontal position of a difference is a reference coordinate even when the donor sequence is reversed or the symbol is wider than the event. An insertion is anchored between reference bases. Use Sequence for individual donor bases.

## One reference interval

The main browser owns the interval. Its existing region updates drive the graph query. In the other direction, the graph previews a new interval locally and uses the same session update as **Go to MICB**. No graph query or history entry is needed for a pointer movement. Releasing a drag or finishing a wheel burst commits the change once. Switching intervals or views cancels a pending wheel timer.

- For a drag, subtract the horizontal displacement as a fraction of the plot width times the current number of bases. Round to a whole base and clamp the result to the indexed fragment containing the view.
- For a wheel burst, hold the first pointer position fixed. Accumulate vertical deltas until 150 ms of inactivity. Each 300 pixels doubles or halves the span, with an eightfold limit per burst. Round the pointer offset separately in each span to avoid accumulating rounding errors. The normal bounds are 5 bp to 150 kb, limited by the fragment. A smaller interval opened elsewhere can remain smaller.
- The shared guide converts between fractional positions on the two reference axes. It excludes the track label column and clips at the metadata column. A projected methylation mark uses the midpoint of its reference CpG and labels the first base. Native donor positions in Epigenome and the ordinal columns in Walks have no equivalent shared horizontal scale.

## Reproduction checks

The navigation unit tests cover rounding, fragment edges, tiny windows and extreme deltas. The [Chrome check](../scripts/check-pangenome.mjs) uses the bundled graph to verify main-to-panel pan and zoom, hover in both directions, pointer-anchored zoom, mouse and touch dragging, and sequence inspection after a drag.

For a check with donor tracks, open HPRC v2.1 at hg38 chr6:31502001-31505200. Choose Tube and enable **5mC + genes**. Hover over the loss marker at reference base 31,502,370. The guide should cross both rows and the main tracks. Drag, cancel with Escape, then zoom with a series of short wheel movements. A single **Undo** should restore the original 3,200 bp interval.
