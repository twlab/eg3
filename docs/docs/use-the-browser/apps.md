---
sidebar_position: 4
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Apps

Open **Apps** in the top bar and choose a tool. Use the back arrow to return to the list of apps. Select [**Keep open**](browsing-ui.md#work-with-panels) to work with the tracks while the panel is open. Press **Esc** or click **×** to close it.

![The Apps panel with Track Calculations and Go Live in the Full browser](./img/apps-menu.png)

On smaller screens, scroll or drag the lower-right corner of the panel to see more tools. **Export Movie** is available in the full browser. **Go Live** appears on sites that support presentations.

- [Region Set View](#region-set-view) displays genes or regions side by side.
- [Pangenome](#pangenome) compares two haplotypes against the current reference in the Full browser.
- [Track Calculations](#track-calculations) combines signals into a new track or a downloadable bedGraph.
- [Choose how to average signal](#choose-how-to-average-signal) explains how both plot tools handle gaps and measured zeros.
- [Gene Plot](#gene-plot) summarizes signal over regions and [compares up to four heatmaps](#compare-and-cluster-heatmaps).
- [Scatter Plot](#scatter-plot) compares two numerical tracks over a gene or region set.
- [Save and reopen an analysis](#save-and-reopen-an-analysis) covers figures, tables and plot settings.
- [Session](#session) lets guests save, share and load sessions.
- [Go Live](./share-settings-help.md#go-live) lets a presenter share a view with read-only followers. Signed-in hosts can also [collaborate on tracks](./share-settings-help.md#collaborate-on-tracks) with approved editors.
- [Screenshot](#screenshot) exports selected tracks as SVG, PDF or high-resolution PNG with an optional [figure record](#save-a-figure-record).
- [Export Movie](#export-movie) saves a dynamic track as MP4 or animated GIF.
- [Fetch Sequence](#fetch-sequence) retrieves the genomic sequence of the current view or a list of regions.

## Pangenome

In the Full browser, open **hg38 → Apps → Pangenome**. Choose **Open HPRC v2.1** to compare the current region or **Open at MICB** to start at a known site. EG3 links hg38 to GRCh38 and starts with both HG00438 haplotypes. Use either dropdown to change the comparison. The graph comes from HPRC and the matching path index from WashU. EG3 requests parts of both files when you select the collection.

![Pangenome opening panel with three hg38 examples, tutorial links and controls for opening a local or remote graph](./img/apps-pangenome-start.png)

Try one of three examples on the opening panel. Each moves the main browser to the same region as the graph.

| Example | What to try |
| --- | --- |
| **Open at MICB** | Start in Linear view. Switch to Tube to see where the paths separate and rejoin. |
| **MICB insertion** | The insertion after chr6 base 31,498,631 is selected in Walks. Choose **Count walks**, then [**Boundaries**](#check-insertion-boundaries) to inspect the CpGs near each edge. |
| **PTPRN2 · AluYb8** | Compare [the pinned CpG](#compare-cpgs-across-an-alu-insertion) on two donor sequences. This example needs the HG00438 assemblies in the site's HPRC catalog. |

Choose **Change graph** to return to these examples. You can also use the **Examples** menu inside the graph to explore a locus without a preset pin.

Switch between **Linear**, **Tube**, **Variants** and **Sequence**. Select the **?** in the Pangenome header for [navigation help](#navigate-from-either-view). The graph follows a single chromosome interval up to 150 kb. **Go to MICB** returns to the example site. The separate **MICB** and **KIR3DL1** buttons under **Try HPRC release 1** use a small bundled graph with different donor contigs.

**New to graph browsing?** Select **Video guides** on the opening panel or in the **?** navigation help for [seven narrated lessons](https://www.youtube.com/playlist?list=PLURp6cXW8gkc). To practice offline, download `eg-pangenome-demo-v1.0.0.zip` from the [tutorial release](https://github.com/twlab/eg-pangenome-demo/releases/tag/v1.0.0). Extract it and open `micb.html` for the scored exercise or `videos/index.html` for the captioned videos.

To add the graph to another website, try the [standalone Pangenome viewer](../embedding.md#pangenome-viewer) for JavaScript or React.

### Supported pangenome files

| What you have | Format | Where to open it |
| --- | --- | --- |
| A graph database | GBZ-base SQLite (`.gbz.db`) | [Open file or Open URL](#open-your-own-graph). Choose the matching reference assembly. |
| A separate path index | `.pathindex.db` | Select it together with the original version 4 graph. Skip it if the graph already contains path positions. |
| A quantitative track on a donor assembly | [BigWig](#add-a-custom-bigwig) (`.bw` or `.bigWig`) | **HPRC v2.1 → Signals → Add BigWig**. Choose a local file or direct HTTPS URL for one or both paths. The index is built in. |
| Peaks and intervals on a donor assembly | [BED or BigBed](#add-bed-or-bigbed-intervals) (`.bed`, `.bb`, `.bigBed`) | **HPRC v2.1 → Signals → Add BED / BigBed**. Use plain BED up to 5 MiB or indexed BigBed. |
| Published HPRC assays and genes | BigWig and CAT bigGenePred | Use **Signals** or **5mC + genes** to load the built-in tracks. |
| Comparison figure | [SVG or PNG](#export-a-pangenome-figure) | Use **Export figure** in Linear, Tube, Variants or Epigenome. |
| Saved measurements | TSV | **Export signals**, **Export intervals**, **Export CpGs** and **Export site** produce tables for analysis. These are output files. |

A raw `.gbz`, GFA or VCF cannot be opened as a graph database. For data on the **reference** such as an hg38 BigWig, bedGraph, BAM or VCF, use the main [Tracks menu](../tracks/track-categories.md#kinds-of-tracks). The main tracks follow the graph's reference interval.

### Share a pangenome view

In the Full browser, choose **Pangenome → Share view**. Each new link starts with custom URLs unchecked. You can send a comparison without signing in or uploading the data.

1. Check the assembly, interval, paths and display mode. Select **Include browser tracks** to send the current regular tracks and highlights as well. Leave it off to use the genome’s default tracks.
2. Choose the sources to share. For a graph opened with [Open URL](#open-your-own-graph), select **Include graph and index URLs**. The graph and its matching index travel together. If the graph has its own path positions, select **Include graph URL**.
3. For an **HPRC v2.1** comparison, you can select up to eight visible public [BigWig](#add-a-custom-bigwig), [BED or BigBed](#add-bed-or-bigbed-intervals) tracks. Both paths of a paired track must have eligible URLs. Choose **Copy link**.

![A hosted graph and its path index selected alongside the regular browser tracks](./img/apps-pangenome-graph-share.png)

The screenshot shows MICB in a local preview, with the HPRC graph and the WashU path index entered through **Open URL**. Use direct HTTPS URLs on hosts your colleague can reach. The BED address below is illustrative. A local file, a signed URL with a query string, a URL with credentials or a URL containing a fragment cannot be included as a graph source.

![Choosing a public BED track for one HPRC haplotype](./img/apps-pangenome-share.png)

**Starting from the main browser.** When the comparison has eligible sources, choose **Share → URL → Choose pangenome sources**. This opens the same dialog with **Include browser tracks** checked. The normal full link, shortened link and QR code stay unchanged.

**Opening a link.** Check the host names and file paths before choosing **Open graph** or **Load tracks**. Choose **Skip graph** to keep exploring the ordinary browser tracks, or **Skip tracks** to use the built-in graph without the additional signals. The review covers the selected pangenome sources. Regular browser tracks, built-in graphs and selected built-in assays load independently.

![Reviewing the graph and path index before making either request](./img/apps-pangenome-graph-review.png)

![Reviewing a custom signal track before requesting its data](./img/apps-pangenome-review.png)

When a separate index supplies a graph fingerprint, the link records it. If that fingerprint changes, ask the sender for an updated link. Without a separate index the browser checks the reference and selected paths but cannot verify that the graph file is unchanged.

**What reopens.** The link records the graph release, assembly, reference interval, ordered paths, display mode and built-in overlay choices. **Sequence** keeps the selected site. **Epigenome** keeps a [pinned CpG](#pin-and-share-a-cpg) and its source path. **Overview** keeps the metric and any selected chromosome bin. **Walks** keeps the selected interval or insertion boundary. Choose **Count walks** to recompute the results. The link points to source files, so a provider update can change the results. Keep a TSV export if you need the original measurements.

:::caution Share with trusted recipients
Anyone with the link can read the selected URLs and labels or forward the link. Sharing does not grant access to data on the file server. Never include secrets in file names or paths. If you include regular browser tracks, check their URLs too. Send the complete link using a trusted channel.
:::

The Browser clears the comparison fragment from the address bar on arrival. Extra graph and signal URLs stay out of automatic saves, session JSON, online sessions and TinyURL. To reopen those sources later, use the original link. Built-in comparisons stay in the [local session](./manage-sessions.md#save-a-pangenome-comparison). If a full link is too long, uncheck **Include browser tracks** and send the regular session separately.

### Export a pangenome figure

Use **Export figure** for the comparison in the Pangenome panel. To include the main browser tracks in a separate image, use [Screenshot](#screenshot).

1. Try **hg38 → Apps → Pangenome → Open at MICB → Examples → MICB signals**. Check **5mC + genes** to add ONT methylation and CAT transcripts to Fiber-seq and Kinnex RNA.
2. Choose **Linear**, **Tube** or **Variants** to line up the donors on the reference. Choose **Epigenome** to show each donor on its own axis, including inserted sequence. In that view, the ribbons connect the reference to each donor. The same horizontal position on two donor axes can represent different bases.
3. Wait for the tracks to load. Choose **Export figure** below the graph or above the rows in **Epigenome**. Scroll inside the preview to check a tall comparison.
4. Choose **Download SVG** for editable text and vector paths. For slides, choose a **PNG scale** from 1× to 4× and check the pixel dimensions before downloading. If the PNG is too large, lower the scale or use SVG.

![Export preview showing both HG00438 haplotypes around MICB with methylation, CAT, Fiber-seq and Kinnex RNA](./img/apps-pangenome-export.png)

The figure includes all displayed comparison rows, even those below the bottom of the panel. It keeps the current theme, signal bins and visible interval labels. In **Epigenome**, a pinned CpG adds a marker, native cytosine coordinate and available score to each matching row. The summary includes a difference when both scores exist. Hover guides stay out of the export. A larger PNG increases image resolution. To see more detail, zoom in or widen the panel before exporting. Retry or hide failed tracks first.

**Before sharing**, review the preview for sample names, annotations and measurements from local or private tracks. EG3 creates the image in your browser. It omits the source links and file paths. Keep the relevant TSV downloads for analysis and a [comparison link](#share-a-pangenome-view) to reopen the view.

### Navigate from either view

In **Linear**, **Tube** and **Variants**, you can move both views from the graph. The **?** in the panel header keeps the instructions handy even when extra signal rows put the legend out of sight.

- Move the pointer over a track or graph row to see the same reference position in both views. Hovering over a methylation bar snaps the guide to the CpG midpoint and displays the first base of the pair.
- Drag horizontally on the graph or its ruler. The preview shows the destination. Release to move both views, or press **Escape** to cancel.
- Point at a site, then scroll up to zoom in or down to zoom out with a mouse wheel or two fingers on a trackpad. To scroll through rows without zooming, scroll over the row labels. **Undo** returns to the previous region. Graph gestures stay inside the current reference fragment and stop at 150 kb. Use the main browser or **Overview** to move farther.
- Click a graph path or difference to inspect the sequence. **Zoom here** opens 101 bp around the selected position when the current window is wider.

![A single reference guide links the main MICB tracks to the Tube view and two haplotype methylation profiles](./img/apps-pangenome-navigation.png)

In **Sequence**, select a position on the ruler or use the arrow keys while the ruler has focus. **Epigenome** uses native donor positions, and **Walks** compares graph nodes or CpGs. Use the main browser toolbar to pan or zoom in these views. Moving the window clears the walk count and any loaded heatmap. Export the matrix first to keep a copy.

### Explore the genome and zoom to a graph

With **HPRC v2.1**, choose **Overview**. The same map appears automatically when the main browser spans chromosomes or shows more than 150 kb. Orange marks the current region. Click a chromosome to examine its 100 kb bins. Click the plot or use the slider to select a bin, then **Open bin** or **Open middle 10 kb** to see individual paths in the main browser region.

![GRCh38 overview with the current interval marked on chromosome 6](./img/apps-pangenome-overview.png)

![Chromosome 6 branch density and controls to open a selected bin](./img/apps-pangenome-chromosome.png)

**Branch points / kb** counts GRCh38 node ends with two or more different outgoing paths to the next node. **Node ends / kb** also counts ends where the graph simply divides a sequence into pieces. Both rates use 1,000 A/C/G/T reference bases as the denominator. Gray marks bins without called bases. Small denominators can exaggerate rates. Hover for details. The color scale saturates at the 99th percentile.

These [precomputed summaries](https://github.com/twlab/eg3/blob/main/scripts/benchmarks/hprc-overview.md) describe the topology of this graph build across all paths. A branch can represent several alleles. Neither measure gives a variant count or allele frequency.

#### When a region is too complex to draw

A region shorter than 150 kb can still exceed the graph visit limit. The browser keeps your current interval and selected paths. For the HPRC v2.1 preset, a small chart shows branch density in nearby 100 kb GRCh38 bins. Underlined bars overlap the current interval. Each value covers the entire bin across the graph, including paths beyond the two you selected. Hover over a bar for the exact counts and coordinates.

Try **hg38 chr1:144225001-144275000** with **Open HPRC v2.1**. Click **Zoom to middle 10 kb** to move both views to chr1:144245001-144255000 and retry the same paths. The button halves smaller windows when needed. You can also choose your own interval with the main browser. For graphs without a matching summary, the zoom option still works.

### Overlay methylation and genes on graph paths

Choose **Open at MICB** in the HPRC v2.1 viewer. Check **5mC + genes** to request each donor's ONT methylation and CAT gene models. The first visit to **Epigenome** also enables the overlay unless you explicitly switched it off. The checkbox follows you between Linear, Tube and Variants and while you navigate the graph. Turn it off to hide the methylation and gene rows. The **Signals** controls work independently.

| View | Where to look |
| --- | --- |
| Linear | Each haplotype has a signal strip below its alignment. |
| Tube | The first haplotype is above the paths, the second below. Follow each color through the graph. |
| Variants | Each row of variant arcs has its own signal strip. |
| Epigenome | Each donor has a separate axis with room for the full inserted sequence. |

Hover over a CpG bar to compare both haplotypes at the same reference pair. The readout shows the **first base of the pair on GRCh38** and the donor's own cytosine position. Click to inspect the bases in **Sequence**. The changed base can be the second letter of the pair. Bar height shows ONT 5mC from 0% to 100%. A short colored mark at the baseline is a measured zero. A gray tick below the baseline means there is no score. Triangles mark CpG gains and losses relative to GRCh38. A lost CpG has no donor measurement.

![Tube view with a shared guide at a lost CpG on HG00438 haplotype 1 and a measured site on haplotype 2](./img/apps-pangenome-tube.png)

The overlay shows one overlapping CAT transcript per donor where available. Only the aligned parts of genes and CpG pairs appear on the GRCh38 axis. Choose **Examples → MICB insertion → Variants**, then click **15 inserted CpGs** to open their full native interval. **Native only** includes other pairs without a direct reference mapping, such as a CpG spanning a junction. A partial, repeated or ambiguous donor mapping can leave an overlay unavailable.

![Variant arcs aligned with the measured CpG bars and a link to the 15 inserted CpGs](./img/apps-pangenome-variants.png)

**Examples → chr17 shared path** opens two different donors on the same graph walk. Compare the scores near chr17 position 250,331. Choose **Walks → Count walks** to check how many haplotypes follow the same route. The example uses the interior between the two flanking nodes. In this graph 113 of 460 spanning haplotypes follow that complete walk. A single node can belong to several different walks and have a higher count. Each measurement belongs to the donor on its own row.

### Compare CpGs across an Alu insertion

For a preselected CpG, choose **PTPRN2 · AluYb8** on the opening panel and skip step 1. To select the site yourself, choose **Open HPRC v2.1 → Examples → PTPRN2 · AluYb8**. The top path, HG00438#2, carries a 335 bp insertion containing an AluYb8. HG00438#1 follows the direct path. The same CpG can appear at different horizontal positions.

1. Click **PTPRN2 · AluYb8 · CpG 157,558,159** above the rows. The guides mark the same reference pair on each native axis. In this example the top row has **87.1%** methylation at C 159,919,960 and the bottom row has **50%** at C 157,945,564.
2. The pin stays in place when you move the pointer. The difference is **+37.1 percentage points (pp)**. The browser subtracts the second path from the first, using the original scores before rounding. **Linear**, **Tube** and **Variants** show the same difference for aligned pairs with **5mC + genes** enabled.
3. Choose **Unpin**, then hover over a purple bar inside the insertion. These 24 CpGs have no match on the direct path. To try two insertion carriers, change the second path to **HG005#1**. A **Shared graph CpG** requires the same unique, oriented graph positions for both C and G on the two native paths.
4. Try the green bar at reference position **157,558,081**. Both paths have CG where GRCh38 has CA. Click the bar, then choose **View sequence** to inspect the changed second base.

![Two native axes in the PTPRN2 example with the guides at different positions and a difference of 37.1 percentage points](./img/apps-pangenome-ptprn2.png)

In **Epigenome**, tab to a methylation row and use the arrow keys to step through crowded marks. **Home** and **End** jump to the first and last marks. **Space** pins the current site or releases the pin. **Enter** opens a mapped pair in Sequence. **Escape** clears the guides and pin.

**Reading a comparison.** Reference matches use both bases of the projected pair. Gains and losses describe the sequence relative to GRCh38. A missing match can also reflect an ambiguous mapping. A lost site, missing score or unavailable track leaves the difference blank. Measured zeroes count. The example shows one donor and cannot establish whether the insertion caused the difference. **Export CpGs** saves the underlying calls. Hovering gives a temporary preview.

### Pin and share a CpG

1. Open **hg38 → Apps → Pangenome → Open HPRC v2.1**. Choose **Examples → chr5 · AluYa5**. HG00621#1 carries a 324 bp insertion and HG00621#2 follows the direct path.
2. Choose **chr5 · AluYa5 · CpG 3,995,205**, or click a bar in **Epigenome** to pin a different site. At this reference position the example shows **50%** at native C 4,116,032 and **33.33%** at C 4,022,474. The difference for this donor is **+16.67 pp**.
3. Choose **Share view** in the Pangenome panel. Check the pinned site and path order, then choose **Copy link**. A colleague opening this link in a compatible Full browser sees the same site highlighted, with scores read again from the source tracks.
4. Use **View sequence** on a mapped site and return to **Epigenome** to see the pin again. Click another bar to move the pin, or choose **Unpin**. Changing the interval or haplotypes clears it.

![Pinned chr5 CpG on two native paths with a 16.67 percentage point difference](./img/apps-pangenome-pin.png)

A mapped pin identifies the two-base reference window. For a **Native only** CpG the link uses the two oriented graph positions, so a site inside an insertion can also be shared. A missing counterpart leaves just one marker. If EG3 cannot uniquely identify the site on its source path, it warns you and leaves the comparison unpinned. Choose **Export figure** to capture the displayed result or **Export CpGs** to save the full table.

### Compare Fiber-seq accessibility and Kinnex RNA

In **hg38 → Apps → Pangenome**, open HPRC v2.1 and choose **Examples → MICB signals**. The browser opens a 20 kb interval on chromosome 6 with HG00438#1 above the graph and HG00438#2 below.

![Tube view of MICB with accessibility and strand-specific RNA for each HG00438 haplotype](./img/apps-pangenome-signals.png)

1. Open **Signals** to choose **ONT Fiber-seq**, **PacBio Fiber-seq** or **Kinnex RNA**. Close the controls to keep the selected rows. Check **5mC + genes** to add methylation and transcripts.
2. In **Linear**, **Tube** or **Variants**, hover over a signal to see both donors at the same reference base. The ruler gives the GRCh38 coordinate. Each readout gives the corresponding donor position and original score. Click the signal to inspect the sequence. Drag or scroll to change the region.
3. Choose **Epigenome** to include signal within inserted sequences. Each row uses its own donor axis. A matching horizontal position can represent different bases on the two axes.
4. Choose **Export signals** for a TSV of the original intervals clipped to each donor window, including native-only sequence. Coordinates are one-based and inclusive. The reference columns identify the requested window. The native start and end identify each measurement. The file includes the graph identifier, assembly, path, strand and read status. Source URLs are included for built-in HPRC tracks only.

**Reading the plots**

- Brown peaks show the percentage of accessible fibers. Both donors use the same vertical scale for each platform. The upper limit adjusts to the current interval.
- Kinnex shows haplotype-specific RNA signal. Green rises above the baseline for the native plus strand. Purple extends below for the native minus strand. Negative scores encode strand direction. The values are the published BigWig scores. EG3 does not convert them to TPM or read counts.
- A colored baseline marks measured zero. Empty space means the track or graph has no value for that position. **Unavailable** means EG3 could not verify a matching file, assembly or contig. **No records here** means a verified file returned no records in the window. **Retry** repeats a failed read.
- When several bases occupy a pixel, the plotted height averages covered bases only. The hover and TSV preserve individual measurements. Visual differences alone cannot establish allele-specific regulation.

Availability varies by sample. To try PacBio Fiber-seq, select **HG01258#1** and **HG01258#2** at the same locus, then choose **PacBio Fiber-seq**. EG3 reads the [HPRC epigenome track list](https://epigenome.humanpangenome.org/data/tracks.tsv) on demand and requests ranges from the [public HPRC Release 2 files](https://registry.opendata.aws/hprc-epigenome/). Your mirror needs the [HPRC assembly catalog](../genomehub.md#hprc) and access to those hosts.

### Add a custom BigWig

Compare a numerical measurement such as ATAC-seq or ChIP-seq signal on the **native coordinates of each haplotype**. This requires the **HPRC v2.1** preset and the [HPRC assembly catalog](../genomehub.md#hprc). The bundled release 1 examples and manually opened graphs use different paths.

#### Try two example files

These tiny files contain **synthetic signed scores** for testing. The heights have no biological interpretation.

1. Download <a href={useBaseUrl('/downloads/pangenome/micb-hap1.bw')} download="micb-hap1.bw">micb-hap1.bw</a> and <a href={useBaseUrl('/downloads/pangenome/micb-hap2.bw')} download="micb-hap2.bw">micb-hap2.bw</a>.
2. In **hg38 → Apps → Pangenome**, choose **Open at MICB** in the **HPRC release 2** row. Select **Tube → Signals → Add BigWig**.
3. Enter **Demo score**. Choose the first file for **HG00438#1** and the second for **HG00438#2**. Select **Add signal**.

![Local BigWig inputs for the two HG00438 haplotypes](./img/apps-pangenome-bigwig.png)

4. Click **Signals** to fold the controls. Hover near hg38 **chr6:31502372**. The two donor positions show **8.5** and **−5.25** on a common scale. A thin colored line indicates a recorded zero. A blank section indicates a gap.

![A shared cursor shows positive and negative synthetic scores at the same reference base](./img/apps-pangenome-bigwig-result.png)

#### Prepare your own files

- Use [BigWig](../tracks/file-tracks.md#bigwig) with non-overlapping, finite values on the exact donor assembly. For each contig, use either its full path name (for example, `HG00438#1#CM089172.1`) or its versioned accession (`CM089172.1`). Include only one of those names. The full contig length must match the assembly. A signal in hg38 `chr6` coordinates belongs in **Tracks**.
- Give each measurement a label. Leave one input blank if only one path has data. If one file contains both paths, choose it for both inputs. Compare values expressed in the same units. EG3 preserves the original signs and does no normalization.
- For **HTTPS URLs**, use direct links with [CORS](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors) and byte ranges enabled. Redirects, embedded usernames and passwords, and URL fragments are unsupported. Local files stay on your device. EG3 still reads public assembly metadata to verify the contig.
- Signals follow the selected path names through pan, zoom and reordering. Use the checkbox to hide a signal or **×** to remove it. If you selected the wrong file, remove the signal and add it again. Closing the graph or refreshing clears these assignments.
- **Linear**, **Tube** and **Variants** show positions mapped to GRCh38. **Epigenome** includes native-only bases. **Export signals** includes the label, original scores and native intervals. Local filenames and custom URLs are omitted. Use a label you are comfortable sharing.

The [example generator](https://github.com/twlab/eg3/blob/main/scripts/pangenome-examples/micb-signals.py) shows how to write these BigWigs with Python.

### Add BED or BigBed intervals

Use **HPRC v2.1 → Signals → Add BED / BigBed** to compare peaks or regulatory intervals on one or both donor assemblies. This requires the [HPRC assembly catalog](../genomehub.md#hprc). For features in hg38 coordinates, use the main [Tracks menu](../tracks/file-tracks.md#bed).

#### Try the MICB interval example

The files below contain **synthetic annotations**. Each row offers the same features in two formats. Download one file per haplotype.

| Haplotype | Plain BED | Indexed BigBed |
| --- | --- | --- |
| HG00438#1 | <a href={useBaseUrl('/downloads/pangenome/micb-hap1.bed')} download="micb-hap1.bed">micb-hap1.bed</a> | <a href={useBaseUrl('/downloads/pangenome/micb-hap1.bb')} download="micb-hap1.bb">micb-hap1.bb</a> |
| HG00438#2 | <a href={useBaseUrl('/downloads/pangenome/micb-hap2.bed')} download="micb-hap2.bed">micb-hap2.bed</a> | <a href={useBaseUrl('/downloads/pangenome/micb-hap2.bb')} download="micb-hap2.bb">micb-hap2.bb</a> |

1. In **hg38 → Apps → Pangenome**, choose **Open at MICB** in the **HPRC release 2** row.
2. Choose **Tube → Signals → Add BED / BigBed**. Enter **Demo peaks**. Select `micb-hap1.bed` for HG00438#1 and `micb-hap2.bb` for HG00438#2, then choose **Add intervals**. You can leave one path blank for a single track.

![Adding a BED and a BigBed file to the two donor paths](./img/apps-pangenome-interval-form.png)

3. Close **Signals**. Hover over **Enhancer** near hg38 **chr6:31502372**. The scores are 850 and 600. Compare the overlapping **Promoter** and **Antisense** annotations, then look for **Peak-H1** on the upper path. The files were designed to differ there. A missing annotation alone cannot establish a biological difference.
4. Turn on the [example BigWigs](#add-a-custom-bigwig) to compare scores and intervals together. **Export intervals** and **Export signals** save separate TSVs.

![A paired graph with synthetic BigWig scores, overlapping intervals and a peak on only the upper path](./img/apps-pangenome-intervals.png)

#### File requirements

- **Auto** recognizes `.bed`, `.bb` and `.bigBed` separately for each path. Choose **BED** or **BigBed** explicitly for URLs without an extension. Local files stay on your device. For direct HTTPS links, enable [CORS](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors) and allow byte ranges for BigBed. The assignments last while this graph is open.
- **Plain BED** must be uncompressed, tab-separated UTF-8 up to 5 MiB. The viewer reads the entire file. Use zero-based starts and exclusive ends. For example, the six fields below give the contig, start, end, name, score and strand. The last three fields are optional.

```text
HG00438#1#CM089172.1	31454095	31454415	Enhancer	850	+
```

- **BigBed** has an internal index and supports regional reads. Use it for larger files. This panel reads the outer interval and up to six standard BED fields. For exon structure use the built-in **5mC + genes** overlay. Compressed BED with a separate Tabix index is unsupported here.
- Use the exact donor path and versioned contig, such as `HG00438#1#CM089172.1`, or just `CM089172.1`. Use one naming convention per contig. The viewer checks BED interval bounds against the donor assembly and verifies the full contig length in BigBed. Check that your assembly version matches before importing.

#### Reading and exporting the intervals

Teal arrows point right, purple arrows point left and blue blocks have no strand. Directions follow the display orientation. Hover shows the original donor strand and coordinates. Up to six rows separate overlapping features. Zoom in to resolve crowded labels or windows with over 10,000 records per input.

**Linear**, **Tube** and **Variants** show only the segments aligned to GRCh38. **Epigenome** also shows donor-only sequence. Hovering in a reference view compares annotations covering the same reference base. It does not match features by name.

**Export intervals** saves one row per overlapping donor record, including hidden and donor-only features. The TSV uses one-based inclusive coordinates. Native bounds cover the full feature. The `ref_segments_1based` column lists its mapped pieces in the current view. The file includes labels, names and scores. It omits source URLs and local filenames.

The [Python example generator](https://github.com/twlab/eg3/blob/main/scripts/pangenome-examples/micb-intervals.py) writes both formats from the same records.

### Compare native measurements and count graph walks

1. Choose **Examples → MICB gene**. In **Epigenome**, the ribbons connect GRCh38 with each donor's own coordinate axis. EG3 retrieves ONT methylation and up to three overlapping CAT transcript models per row from the matching HPRC catalog tracks. Click a mapped CpG, then choose **View sequence**.
2. Choose **Examples → MICB insertion**. On HG00438#1 the purple region contains 178 inserted bases after GRCh38 chr6 position 31,498,631. Its 15 CpGs have measurements on the donor sequence. The second haplotype goes directly between the flanks. **Export CpGs** keeps donor coordinates and leaves unavailable reference positions empty. A measured zero, a missing score and an absent site have different meanings.

![HG00438 methylation and transcript models on two native axes with 15 CpGs in the inserted sequence](./img/apps-pangenome-insertion.png)

3. Choose **Walks → Count walks** at the insertion. Each row represents a distinct sequence of oriented graph nodes between the two flanks. Of 462 spanning sample haplotypes, 365 take the direct edge, 97 carry inserted sequence and 32 follow the exact 178 bp walk. Each measurement in Epigenome belongs to its displayed donor.
4. Select a node to see which walks share it. **Export walks** saves the paths and sample assignments. Try **Examples → MICB repeat → Count walks** to compare many similar sequences at a second site.

![Nine walks across the insertion boundary with the two HG00438 paths identified](./img/apps-pangenome-insertion-walks.png)

To see these same two ONT tracks alongside the public pairwise alignments, [open the matched GenomeAlign example](comparative-browsing.md#compare-hg00438-at-micb).

For your own region, zoom to at most 3,200 bp for **Walks**. Select an interval or use **Insertion after** with a one-based reference position. Counts include sample haplotypes that unambiguously span both anchors. Reference paths, incomplete traversals and ambiguous matches are excluded. Counts describe the selected graph and can depend on the anchors. They do not estimate population frequencies. The MICB examples restore both HG00438 paths.

### Check insertion boundaries

In a repeat, several placements of an insertion can leave exactly the same DNA when you remove the inserted bases. The CpGs inside those placements can differ even when their count stays the same.

1. Open **hg38 → Apps → Pangenome → MICB insertion**. In **Walks**, keep **Insertion after** at `31498631` on chr6 and choose **Count walks → Boundaries**.
2. Choose **HG00438#1** under **Insertion path**. Only paths with inserted sequence and a verified donor interval appear here. The dashed lines mark the original graph placement. The shaded interval shows the selected placement.
3. Select **−8** or use the slider's arrow keys to move in single bases. Both placements contain 15 CpGs. Open **Inspect 17 CpG positions** to see the two pairs that entered and the two that left. Choose **Reset to graph** to return to zero. These shifts follow increasing donor coordinates, even on a reverse walk. They do not change the graph, its support counts or the main browser region.

A **stable** CpG (circle) keeps both bases inside at every equivalent placement. A **boundary-dependent** CpG (square) belongs to some placements only. Hollow squares fall outside the current interval. The plot shows up to 512 possible pairs. For larger sets use the paged table or export. A unique placement needs no slider. If the flanks are ambiguous or too short, EG3 reports that it cannot resolve the boundaries.

EG3 reads ONT methylation for the selected donor across all possible placements. Moving the slider requires no further downloads. The mean gives equal weight to each complete CpG inside the selected interval. EG3 shows means only when every possible pair has a measurement and the corresponding interval contains a pair. **NA** means the score is unavailable. A measured zero counts. Differences are in percentage points (pp).

**Export boundary CpGs** saves one TSV row per possible pair with its one-based donor coordinates, membership at the graph and selected placements, measurement status, means, shift range and source identifiers. Save this table to retain the comparison. **Share view** reopens the reference boundary for counting but does not save the inspection path or shift.

### Compare methylation across a graph walk

1. Open **Examples → chr17 shared path → Walks**. Keep the suggested interval and choose **Count walks → Methylation**. The grid groups haplotypes by the exact sequence of oriented nodes between the two flanks. The selected paths appear first.
2. Choose **Load 12 profiles**. Each row uses its own HPRC assembly and ONT methylation file. Hover over a cell or focus a row and use the arrow keys. In column 54, compare HG01496#1 and NA18522#1 at the same CpG on their shared 743 bp walk.
3. Select a walk heading to see its full membership. Filter by sample or phase, for example `HG01496#1`. **Load all** asks before requesting every remaining eligible profile in the filter. **Stop** keeps finished rows. **Retry** repeats failed reads. Switching to **Walk support** stops pending reads and keeps completed profiles for this count. Leaving Walks or recounting clears them.

![Individual ONT percentages grouped by shared walks across the chr17 example, with one graph CpG highlighted](./img/apps-pangenome-matrix.png)

The numbers above the grid are graph CpG columns. Spacing is uniform. Each column matches **both** bases by oriented graph node and position within it. A hatched cell means this walk lacks that exact pair. A different pair nearby may occupy another column. Light turquoise includes measured 0%. Solid gray means the file returned no call. An empty outlined cell awaits loading. A dot indicates an unavailable source or mapping. An orange outline indicates a failed read.

Try **Examples → MICB insertion → Walks → Count walks → Methylation**. Select the 178 bp walk to inspect its 32 haplotypes. All 15 internal CpGs are outside the GRCh38 walk. The 365 paths taking the direct edge lack those pairs and require no signal requests.

**Export matrix** saves all paths matching the filters, including collapsed rows and unloaded cells. The TSV includes the graph identifier, flanks, walk number, sample and phase, native positions, data source and call status. Positions and column numbers start at one. Match W1, W2 and subsequent walk numbers to the data rows of **Export walks** from the same count. Use the node pair and graph identifier when comparing exports. A successful file read can return no calls. These percentages contain no read depth information.

### Check a CpG on two haplotypes

1. Choose **Open at MICB** and then **Sequence**. You can also click a path or a difference in Linear, Tube or Variants.
2. Choose **CpG changes**. The arrows step through four changes for these two HG00438 paths. Click a letter to move the selection or enter a one-based reference position and press Enter. **Zoom here** moves the main tracks to a 101 bp window.
3. At chr6 position 31,502,371 the reference has G. The first haplotype has A, changing CG to CA. **No CpG** means this sequence lacks the site. The second haplotype retains CG. Click **Load ONT** on that row to see the reported methylation percentage at its native cytosine.
4. **Export site** saves a TSV with the selected alleles, native positions, orientation, graph hash when available and any ONT values loaded for this site. **Check tracks** verifies the assembly for the visible interval. Choose **Open tracks** to open that donor interval in a new tab.

![A CpG loss on HG00438 haplotype 1 and a 54.17 percent ONT methylation measurement on haplotype 2](./img/apps-pangenome-sequence.png)

The letters face the graph reference. **Native DNA** follows the donor contig, so a minus-strand row can show a complementary base. An insertion (+) appears before its reference position. A dot marks a gap in the insertion column, a minus sign marks a deletion, and a question mark means the mapping is unavailable. A diamond marks an unequal replacement. The exported native interval covers the complete replacement allele.

The CpG filter counts single-base substitutions that change a directly aligned CG pair. It skips uncertain pairs and does not scan inside insertions. With the HPRC release 2 shortcut and a compatible HPRC genome catalog, the browser can check [UCSC-hosted ONT measurements](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/471/515/GCA_018471515.2/contrib/hprc2annot/methylation.html) on request. **No data** means no usable measurement was returned. **0%** requires an actual zero in the track. Missing or ambiguous mappings can leave the controls unavailable. The percentages alone do not show read depth.

### Open your own graph

Choose the matching assembly first.

- **Open file** accepts a GBZ-base graph (`.gbz.db`). If you have a separate path index (`.pathindex.db`), select both files in the same dialog.
- **Open URL** accepts a direct public HTTPS graph link. Enter the matching **Path index URL** if the provider distributes the index separately. A graph with embedded path positions needs only the graph link.

Choose the graph reference that matches your assembly and click **Link**. If the graph and index versions disagree, the viewer stops. Ask the data provider for the matching pair. Hover over the short graph identifier in the panel header to see the expected source SHA-256. The index format appears alongside it. Graph connections stay in the current tab.

- [Follow the illustrated MICB tutorial](https://github.com/twlab/eg-pangenome-demo) to compare releases, open the example files locally and check the displayed sequences against NCBI.
- [Build a path index with gbz-pathindex](https://github.com/twlab/gbz-pathindex#build-your-own-index) or [check a hosted graph for changes](https://github.com/twlab/gbz-pathindex#check-versions-and-host-the-pair). Both commands run outside EG3.
- To compare assay tracks on individual assemblies, see the [HPRC genome collection](pick-genome.md#hprc).

## Region Set View

A region set lets you compare the same tracks across genes and genomic regions, even on different chromosomes. Save a set in the current session to view its regions side by side or use it in [Gene Plot](#gene-plot) and [Scatter Plot](#scatter-plot).

### Create a set

1. Click **Apps**, then **Region Set View**, then **Add New Set**.
2. Choose a **Gene source**. The first source matches the first tab in Gene search. For example, hg38 starts with GENCODE v50. You can also choose another indexed track or **Reference genes** where available.
3. Enter one exact gene symbol, indexed ID, coordinate range or BED row per line. You can mix entries. For example, try these three lines with GENCODE v50 on hg38.

   ```text
   TP53
   ENST00000269305
   chr1:345-678
   ```

   ![The Gene source menu and input list for a new hg38 region set](./img/apps-region-set-input.png)

4. Click **Add** and check the locations and strands. The table shows 1-based positions. The gene symbol gives the whole annotated gene span. Use a transcript ID when you want the start and end of a particular isoform. **Clear** empties the text box.

Only the selected source is queried. [Searchable refBed](../tracks/searchable-refbed.md) supports gene and transcript IDs present in the index. Indexed bigGenePred tracks support exact symbols and transcript accessions. **Reference genes** sends names to the gene service. Coordinates work on their own, even on genomes without gene search.

If a name matches multiple locations, enter the coordinates of the one you want. Each name must be unique within a set. If a row fails or duplicates a name, the browser keeps the list for editing and adds none of the rows. **Stop** cancels a pending lookup.

### Paste coordinates or BED rows

The 1-based range `chr1:101-200` includes both endpoints. Its BED equivalent is `chr1 100 200`, with a 0-based start and an exclusive end. Both cover the same 100 bases. You can use a single base, such as `chr1:101-101`. The entire interval must lie within the chromosome.

Try pasting these two tab-separated BED rows into a new **hg38** set. They reproduce the ALB and TP53 spans from GENCODE v50.

```text
chr4	73397113	73426607	ALB	0	+
chr17	7661778	7687546	TP53	0	-
```

Column 4 supplies the name. Leave it blank or use `.` to generate a name from the coordinates. Column 6 supplies the strand. A missing strand or `.` defaults to forward. Use `-` for a negative-strand promoter. The browser uses one interval per row, even for BED files with multiple exon blocks.

### Edit the set

To follow the promoter comparison below, start a new set on **hg38** with **GENCODE v50**. Paste these 12 symbols and click **Add**.

```text
ALB
AFP
APOA1
TTR
GAPDH
ACTB
TP53
MYC
SOX2
PAX6
GATA1
MYOD1
```

1. Enter `Example promoters` under **Set name** so you can find the set in both plot tools.
2. Under **Flanking region**, choose **Region start** from the **Surrounding** menu. Set **Upstream bases** and **Downstream bases** to `2000` each. You can also center the flanks on **Region end** or extend the **Whole region**.
3. Check **Coordinates to view**. Each window now spans 4 kb around the gene start. The start of a negative-strand gene such as TP53 is at its higher genomic coordinate. By default, the browser flips negative-strand regions to read 5′ to 3′.

:::tip
Select **No flip for regions on the negative strand** to show all windows in increasing genomic order. The set remembers this display preference. The strand, promoter coordinates and Gene Plot orientation stay the same. For example, TP53 still shows `chr17:7685547-7689546` with either setting.

If you saved a set in an older version and a negative-strand gene now shows `+`, delete that row and add it again from the original gene source or BED file. The old set no longer contains the original strand.
:::

![The region set editor with a flanking region of 2 kb around each gene start](./img/apps-region-set-edit.png)

Use whole numbers of zero or more for the flanks. **Region start** and **Region end** need at least one base on one side. The browser trims flanks at chromosome ends. If the entire window falls outside the chromosome, adjust the flanks before saving.

Click **Save changes** to add the set to the list or **Cancel** to discard it.

![A saved region set](./img/apps-region-set-list.png)

Use the pencil icon (**Edit set**) to change a set or the trash icon (**Delete set**) to remove it. In the editor, click a column heading to sort the table or **Delete** to remove a row. Under **Add or remove regions**, enter a range in **Locus**, optionally give it a **Name** and click **Add**. To paste more genes or coordinates, click **Add Multiple** and check the **Gene source** for the new rows. Existing rows keep their saved coordinates.

For sets with more than 50 regions, use **Filter by name or chromosome** to search across all pages. Use the arrows next to the page number to move between pages. Sorting and filtering only change the table. **Save changes** checks and saves every remaining region in the original order, including rows hidden by the filter.

### Enter and exit the region set view

Click **Enter View** next to a set. Its row now shows **Active view**, and **Exit region set view** appears at the top of the panel.

![A region set in use as the current view](./img/apps-region-set-active.png)

Close the panel to see the regions side by side in set order. The navigator shows the set name, region count and display direction of each window. A right arrow means coordinates increase from left to right. A left arrow means they decrease. Hover over a label to see its full name and genomic range.

Drag across the navigator to focus the tracks on part of the set. The shaded area shows which part the tracks cover. When the windows are too narrow for labels, scroll over the navigator to zoom in. Closely spaced dividers disappear at low zoom so you can still see the data. For bigWig and bedGraph tracks, smoothing stops at each region boundary so signal from one window cannot change its neighbor.

Use **Highlight** to mark part of a window. The **Highlight list** shows genomic coordinates. **Jump** returns to the copy you marked, even when the same locus appears twice. Switching sets hides the previous set’s marks. Switch back to see them again.

Renaming a set preserves the zoom and highlights. Changing its regions, flanks or display direction clears that set’s highlights because they may no longer line up. **Undo** restores the previous set and view together, including after deletion.

To reproduce the view and plots below, add **GENCODE v50** from [**Annotation Tracks**](tracks-menu.md#annotation-tracks). In [**Tracks → ENCODE → ChIP signals**](tracks-menu.md#find-an-encode-signal), search for each file accession and add both liver bigWig tracks. The examples use shortened labels.

| File accession | Track label | Signal |
| --- | --- | --- |
| `ENCFF151YYY` | H3K4me3 | Fold change over control |
| `ENCFF905FLR` | H3K27ac | Fold change over control |

![GENCODE v50, H3K4me3 and H3K27ac across twelve promoter windows from ALB to MYOD1](./img/apps-region-set-view.png)

To return to the normal genome view, click **Exit** beside the region count. If the navigator is hidden, open **Apps → Region Set View** and click **Exit region set view**. The browser returns to the position and highlights you had before entering the first set, even if you switched sets. You can still plot the saved set after you exit.

The return position and highlights from inactive views stay on this device. A session download or shared link includes the active highlights. If a colleague opens the session directly in a set, exiting takes them to the genome’s default position.

## Track Calculations

Use **Apps → Track Calculations** to turn one or more bigWig or bedGraph signals into a new local bedGraph. Both the Full and Basic browsers run the calculation on your device. Remote inputs are read directly from their hosts.

### Compare two signals at Pvalb

1. [Open two mouse motor cortex ATAC-seq tracks at *Pvalb*](https://epigenomegateway.wustl.edu/browser/?genome=mm10&position=chr15%3A78204401-78208400&noDefaultTracks=1&hub=https%3A%2F%2Fepgg.github.io%2Fdownloads%2Fplots%2Fmm10-track-calculations.json) from the [Brain Comparative Epigenome](https://epigenome.wustl.edu/BrainComparativeEpigenome/) collection. To use another installation, download the <a href={useBaseUrl('/downloads/plots/mm10-track-calculations.json')} download="mm10-track-calculations.json">example hub</a>, [load it on mm10](tracks-menu.md#add-a-data-hub) and go to `chr15:78204401-78208400`.
2. Open **Apps → Track Calculations**. Choose **Log₂ fold change** and **Current view**. Set **Track A** to **OPC ATAC**, **Track B** to **PVALB ATAC** and **Pseudocount** to **1**.
3. Click **Calculate**. Check the coordinates, coverage and first few rows. Positive values mean higher signal in OPC. Negative values mean higher signal in PVALB. Use **Swap inputs** to reverse the comparison, then calculate again.
4. Choose **Add track** to see the result alongside the original tracks. You can use the new track in another calculation, Gene Plot or Scatter Plot. Choose **Download bedGraph** to keep the full-precision values.

![Track Calculations showing log₂ fold change for OPC and PVALB across 4,000 bases with a preview of the bedGraph rows](./img/apps-track-calculations.png)

### Choose an operation

| Operation | How the Browser calculates each score |
| --- | --- |
| Subtract | A minus B. Put the control in B. |
| Ratio | `(A + p) / (B + p)`, where the pseudocount `p` defaults to zero. A zero denominator leaves a gap. |
| Log₂ fold change | The base-2 logarithm of the ratio. Both adjusted scores must be positive. |
| Mean of replicates | The arithmetic mean at each base covered by all selected tracks. Use **Add replicate** for more than two tracks. |
| Normalize | Subtract the mean and divide by the population standard deviation across the entire scope. Each covered base has equal weight. A constant signal has no defined z-score. |
| Smooth | Average the signal in fixed bins aligned to the start of each chromosome. The default width is 100 bp. Gaps and region boundaries split bins. |

**Scope** can be the current view or an entire [saved region set](#region-set-view), including its flanks. Overlapping or repeated regions count once. The calculator uses original scores, including measured zeros. Missing data stay empty, even with a pseudocount. If the combined inputs exceed one million records, zoom in or choose fewer regions.

**The result keeps its original coordinates when you pan.** Calculate again to cover a different region. Download before closing the panel if you need a copy. The bedGraph uses zero-based starts and exclusive ends. Reopen it on the same assembly through [Tracks → Local Text Tracks](tracks-menu.md#local-text-tracks). A shared browser link does not include local file contents.

## Choose how to average signal

For new plots, **Average** defaults to **Covered bases**. Each base with a score counts equally. Gene Plot averages each bin separately. Scatter Plot averages each track over the region using that track’s own covered bases.

For example, suppose a 100 bp window has 60 bases scored 5, 20 scored 0 and 20 with no data. The mean is `(60 × 5 + 20 × 0) / 80 = 3.75`. The 80 covered bases include the measured zeros and exclude the gap. A record spanning a boundary contributes only the bases inside each bin or region.

If coverage is incomplete, **Coverage** counts regions with partial data and those without data. In Scatter Plot, a region is **unpaired** if either track has no data. A paired region counts as partial if either track covers only part of it. Hover over a point, line or heatmap cell to see how many bases contributed to the value.

**Covered bases** reads the original records. If records overlap within a track, resolve the overlap so each base has at most one score. If a track exceeds 1,000,000 records across the selected regions, try fewer or shorter regions.

## Gene Plot

Gene Plot divides each region, including its [flanking sequence](#edit-the-set), into bins. It reads each region 5′ to 3′ relative to its strand and averages the signal in each bin. Bin widths round to whole bases, so the number of bins can vary slightly when region lengths differ. Choose a bigWig or bedGraph track from the current view.

1. Open **Apps** > **Gene Plot**. If you have no region sets, [create one](#create-a-set) in the same panel.
2. Choose your **Region set** and **Numerical track**. For this example, choose **Example promoters** and the H3K4me3 signal.
3. Choose a **Plot type** (**Box**, **Line** or **Heatmap**) and set **Data points** to the number of bins per region (50 to 100). With 50 bins across each 4 kb window, each bin covers 80 bases.
4. Under **Average**, keep [**Covered bases**](#choose-how-to-average-signal) for a new analysis. To reproduce the screenshots and GAPDH value below, choose **Record ends (legacy)**. Click **Plot**.

With **Covered bases**, a bin with no data leaves a gap in the line, uses the **No data** color in the heatmap and drops out of the box statistics for that position.

The **Box** plot shows the distribution of track values across regions in each bin. Hover over a bin to read the median, quartiles and whiskers. Points beyond the whiskers are outliers. Use **Box color** to change the color after plotting.

![H3K4me3 signal across 12 promoters, summarized in 50 box plots](./img/apps-gene-plot-box.png)

The **Line** plot draws one line per region. Hover over the highest peak. In this example, GAPDH reaches about 40.4 at bin 39. Click a name in the legend to hide or restore its line.

![The cyan GAPDH line peaks near bin 39](./img/apps-gene-plot-line.png)

The **Heatmap** shows one row per region. Hover over the same bin in the GAPDH row to check its value.

![H3K4me3 heatmap with a strong signal in the GAPDH row](./img/apps-gene-plot-heatmap.png)

Changing the plot type redraws the same data. Click **Plot** again after changing the set, track, average or number of data points. The chart fits the panel as you resize it.

Drag a rectangle to zoom in, or use **+** and **−**. Choose **Pan** to move around the enlarged plot. Double-click the plot or choose **Reset axes** to return to the full view.

Choose [**Export**](#save-and-reopen-an-analysis) to save the figure, values or complete analysis.

### Compare and cluster heatmaps

To try the controls without loading any tracks, open **hg38**, download the <a href={useBaseUrl('/downloads/plots/hg38-promoters-comparison.json')} download="hg38-promoters-comparison.json">12-promoter heatmap comparison</a> and choose **Apps → Gene Plot → Open analysis**. This example uses the H3K4me3 and H3K27ac signals listed above, with 50 bins per promoter and **Covered bases** averaging.

![Aligned heatmaps of 12 promoters in three groups from the H3K4me3 track, with H3K27ac alongside on a shared scale](./img/apps-promoter-comparison.png)

To compare your own signals, choose a region set, the first numerical track and **Heatmap**. Click **Compare track** for each additional signal, up to four tracks total. Choose the tracks and click **Plot**.

- Each row follows the same interval across all panels. Zoom or pan in one panel to move them together. Hover over a bin to read every track at that position.
- Each track starts with its own color scale. Choose **Shared scale** to compare magnitudes when the tracks use comparable units. Gray marks bins with no data.
- **Rows** changes the order across every panel using the first track. Choose **Highest mean first** or **Lowest mean first** to rank regions by signal. Covered bases weight each bin by its coverage. Legacy mode weights bins equally. **Peak position** sorts by the first maximum from 5′ to 3′. Rows with no data come last.
- **Cluster by signal** groups similar profiles. Choose two to six clusters. In the example, cluster 1 contains GAPDH and cluster 2 contains MYC and TP53. The second track follows that order and does not influence the groups.

The Browser runs deterministic k-means locally on the first track’s bin scores, using Euclidean distance without rescaling each row. Only profiles with data in every bin and the most common complete row length participate. Ties favor the longer length. Other rows appear as **Unassigned**. Identical profiles or small sets can yield fewer groups than requested.

Choose **Create region set** to save the full order or a single group under **Save rows**. Enter a name, click **Save set**, then **Enter View** to inspect the tracks. Saving uses the plotted intervals including flanks, so the new set starts with zero additional flanking bases. Zooming does not remove rows. The source set stays unchanged.

## Scatter Plot

Each point represents one region. Its horizontal and vertical positions show the mean values of the two selected tracks in that region. The plot displays their Pearson correlation as `R`.

1. Open **Apps** > **Scatter Plot**. If needed, [create a region set](#create-a-set) in the same panel.
2. Choose your **Region set**, for example **Example promoters**.
3. Choose a bigWig or bedGraph track from the current view for **Numerical track (X-axis)** and another for **Numerical track (Y-axis)**. The example uses H3K4me3 on the X-axis and H3K27ac on the Y-axis.
4. Set the **Marker size** and **Marker color**. The example uses size 10.
5. Under **Average**, keep [**Covered bases**](#choose-how-to-average-signal) for a new analysis. To reproduce the screenshot and correlation below, choose **Records (legacy)**. Click **Plot**.

![H3K4me3 and H3K27ac across 12 promoters with the GAPDH point highlighted](./img/apps-scatter-plot.png)

Hover over a point to see its two values and the region name. In this example the point at the upper right is GAPDH. The correlation for the 12 promoters is `R = 0.7825`. The plot omits regions missing either measurement. A single pair or a constant axis gives **R unavailable**.

Use **Box select** or **Lasso select** to highlight a group of points. The selection count appears above the plot. The correlation still describes all plotted pairs. **Reset axes** clears the selection and restores the full view. Choose **Export → PNG** to save the current view.

### Create a set from selected points

Choose **Box select** or **Lasso select** and drag around the points you want. Click **Create region set**, review the selected names, enter a new name and click **Save set**. Choose **Enter View** to inspect those intervals or find the set later in **Apps → Region Set View**. **Clear selection** keeps your zoom level.

![The GAPDH point selected for a new region set in Scatter Plot](./img/apps-scatter-region-set.png)

The new set keeps the plotted windows, strands and original region order. Regions without both measurements have no point to select. Duplicate region names get unique suffixes. Saving a set leaves the original plot and its correlation intact.

## Save and reopen an analysis

Try the 12-promoter example without loading any tracks. Download the <a href={useBaseUrl('/downloads/plots/hg38-promoters-gene.json')} download="hg38-promoters-gene.json">Gene Plot analysis</a> or <a href={useBaseUrl('/downloads/plots/hg38-promoters-scatter.json')} download="hg38-promoters-scatter.json">Scatter Plot analysis</a>. Open **hg38**, choose the matching tool under **Apps**, click **Open analysis** and select the downloaded JSON. You should see 50 boxes or 12 points with `R = 0.7825`.

### Choose an export

Click **Export** above either chart. Zooming, hiding a line or selecting points changes the figure. The table always includes the full set.

![Export options for figures, values and a complete analysis](./img/apps-gene-plot-download.png)

| Format | What you get |
| --- | --- |
| SVG | Editable axes, labels and marks. Each heatmap panel embeds its own image. |
| PNG | The current view at 1× to 4×. The default 3× gives 2700 × 1800 pixels. |
| TSV or CSV | All bin values or regional means with names, intervals, strand and track labels. Heatmap tables follow the displayed order and include the original region ID, display row, track ID and cluster. |
| JSON | The plotted values, assembly, intervals, tracks, settings, zoom and selections for **Open analysis**. |
| ZIP | `figure.svg`, `figure.png`, `values.tsv`, `analysis.json` and a `README.txt` describing the calculation. Box plots also include `summary.tsv` with quartiles, whiskers and outlier counts. |

### Reopen or recompute

If you saved a ZIP, extract it first. In the original assembly, choose **Apps → Gene Plot** or **Apps → Scatter Plot**, then **Open analysis** and select the JSON. Opening reads the saved values locally. It leaves the current session alone and makes no requests to the track URLs in the file.

Opening a file also restores **Average**. Version 1 files, including the original box and scatter examples, use the legacy method for that tool. Version 2 files store the `covered-bases` method and the number of covered bases behind each value.

A saved heatmap comparison restores all panels, row order, cluster assignments and color scales. New heatmaps start at the top. Older files without row settings keep their original bottom-first orientation until you choose a new order. In a clustered table, group 0 means unassigned.

To repeat the calculation, keep the **Saved** region set selected. Check the numerical tracks and click **Plot**. To compare methods on the same intervals, change **Average** and click **Plot** again. The browser preselects a remote track only when its address, type, index and chromosome naming match a single track in the current view. Add missing tracks or reopen local files first. The saved intervals already include the flanks. Updated source files can produce different values.

Review the region names, coordinates, values, track labels and URLs before sharing. The JSON can include public file addresses. It omits local file contents and URLs with query strings. Saving and reopening an analysis supports up to 10,000 regions and a 32 MiB JSON file.

### Read the values

Each region has a one-based `region_id` in input order. Coordinates include the flanks and use zero-based starts and exclusive ends. Text that a spreadsheet might treat as a formula starts with an extra apostrophe.

For **Covered bases**, the TSV and CSV exports include a `method` column. Missing measurements are blank in the table and `null` in JSON. A measured zero remains `0`. A box plot bin without data has a count of zero and blank statistics.

- **Gene Plot** numbers bins from 1 in strand order. Use `bin_start` and `bin_end` for the genomic bounds and `covered_bp` for the number of measured bases. The `hidden` column marks lines hidden in the legend. Box plots use type 5 sample quantiles and whiskers extending to the outermost values within 1.5 interquartile ranges.
- **Scatter Plot** reports `x_covered_bp` and `y_covered_bp` separately. Only rows with `paired=true` contribute to the plot and Pearson correlation. The `selected` column marks highlighted points.

### Reproduce legacy plots

Legacy exports use version 1 JSON and omit the method and coverage columns from the tables.

- **Record ends (legacy)** in Gene Plot assigns each overlapping record’s score times its full length to the first bin in genomic order ending at or beyond the record end, or to the last bin if it extends farther. It divides the total by bin width. Empty bins are zero.
- **Records (legacy)** in Scatter Plot gives each overlapping record equal weight, regardless of its length.

Both legacy methods can sample dense indexed bedGraph intervals containing more than 100,000 records.

## Session

Guests can open **Apps → Session**. If you are signed in, use [**My sessions**](manage-sessions.md#my-sessions) on the top bar.

- **Download current session** saves the view as a JSON file. To reopen it as a new session, drop the file under **Load a session**.
- **Download as datahub** saves the track list as JSON so you can reuse it in another view.
- If your site offers [**Save online**](manage-sessions.md#save-online), anyone with the guest link can view and edit the session. The link expires after 90 days and you cannot revoke it early. Check your track URLs for private data or access tokens before saving.

![Guest Session panel with online sharing, JSON downloads and a drop area for a session file](./img/apps-session.png)

For older links, see [Open an old bundle on an upgraded site](manage-sessions.md#open-an-old-bundle-on-an-upgraded-site) or [legacy Firebase bundles](manage-sessions.md#save-a-session-remotely-and-share-it). See [Manage sessions](manage-sessions.md) for more options.

## Screenshot

Open **Apps → Screenshot** to make a figure from the static tracks in the current view. Full and Basic both support SVG, PDF and PNG. The preview is a snapshot. Use **Retake Screenshot** after moving to another region, adjusting a track or waiting for data to load.

1. **Choose tracks.** Open **Tracks** in the Screenshot panel. Check the rows you want in the figure, or choose **None** and start with an empty list. To reuse a selection, first Shift-click rows in the browser or check them in [Track List](tracks-menu.md#track-list), then open Screenshot and choose **Use browser selection**. These choices affect only the figure.
2. **Set up the figure.** Add an optional title and choose the label size and width. Wider labels can keep long sample names on one line. Choose a white, dark or transparent background. Track colors stay the same, so check the contrast in the preview. You can hide coordinates, row dividers and any visible highlights.
3. **Check the preview.** Use **Fit width** to see the full genomic interval or **100%** to inspect details at the original size. Neither option changes the downloaded figure. **Retake Screenshot** keeps your styling and track choices for rows still in the view.
4. **Download a file.** The filename comes from your title or, if you leave it blank, the assembly and region.

| Format | When to choose it |
| --- | --- |
| **SVG** | Edit individual shapes and text in a vector editor. This is a good starting point for a paper. |
| **PDF** | Save a single vector page with selectable text. If the built-in PDF font cannot represent a label, use SVG or PNG. PDF is also unavailable for sides longer than 19,200 pixels. |
| **PNG** | Paste the figure into slides or submit a raster image. Choose 1×, 2×, 3× or 4× and check the pixel dimensions beside the scale. If the result would exceed 32 megapixels or 16,384 pixels on one side, reduce the scale or use SVG. |

SVG and PDF use clipping to show the current region. A vector editor can reveal marks and labels outside that interval. Choose PNG if the file should contain only the visible pixels.

**Example.** Load the [four CH12 bigWig tracks](../tracks/dynamic-tracks.md#create-a-dynamic-track-from-selected-rows) on mm10 at `chr6:52140000-52280000`. Leave the signals as separate rows. In Screenshot, include the ruler, RefSeq and the four signals, then set **Label width** to **160 px**. Here the 1,200 × 461 pixel figure becomes a 3,600 × 1,383 pixel PNG at 3×. Your starting width depends on the browser window.

![Screenshot preview of mouse CH12 histone marks with six tracks, 160 pixel labels and a 3× PNG download](./img/apps-screenshot.png)

The panel lists rows it could not capture. If a track is still loading or has a fetch error, wait or reload that track, then retake the screenshot. Tracks without a vector view, animated tracks and separate 3D panels are excluded. For an animation, see [Export Movie](#export-movie).

### Save a figure record

To keep a record of how you made a figure, check **Include figure record (ZIP)** and choose **Download SVG**, **Download PDF** or **Download PNG**. Your browser creates a ZIP locally with the image and a matching `.figure.json` file. Leave the box unchecked for an image alone.

![Screenshot panel with the ruler and four CH12 signals, the mark color key and Include figure record checked](./img/apps-screenshot-record.png)

The record describes the preview at export. It lists the browser version, capture time, assembly, intervals, image dimensions and tracks in display order. Each track includes its label, source type, selected display settings and any metadata columns included in the figure. Omitted and unchecked tracks stay out. Use **Retake Screenshot** to pick up changes in the browser.

**Check before sharing.** The record includes coordinates even if you hide them in the image. Labels can contain local filenames. Check the title, labels, source IDs and metadata for sensitive information. The ZIP does not bundle the original track files.

File addresses are off by default. When available, **Include public file URLs** lists the data and index links that will go in the record. Check that every link is public. The browser skips local files and addresses with credentials, query strings or fragments. Retaking the screenshot or changing the track selection clears this choice.

<a href={useBaseUrl('/downloads/CH12-histone-marks.figure.json')} download="CH12-histone-marks.figure.json">Download the example CH12 record</a> with public file URLs enabled. Open it in a text editor to see how to interpret the fields.

- **Region.** The browser displays `chr6:52140000-52280000`. In `view.intervals`, the same span starts at `52139999` and ends just before `52280000` in zero-based coordinates. Region Sets preserve interval order, repeats and strand.
- **Scale.** Read `axisDomains` for the numerical ranges drawn in the figure, including shared scales. These values retain more precision than the printed tick labels. Rows without a numerical axis have an empty list.
- **Size.** Layout values and track heights use unscaled pixels. Highlight positions start at the left edge of the plot. For a PNG, `figure.widthPx` and `figure.heightPx` include the chosen scale.

Keep the original data versions if you need to reproduce the figure later. Public files can change. To reopen an interactive view, save a [session](#session) separately.

### Include metadata in a figure

Add columns such as **sample** and **assay** from [Metadata](browsing-ui.md#metadata) before opening Screenshot. The preview and all three downloads include those headings and colored boxes beside the tracks. Turn on **Color key** to print the values for the included tracks below the figure. In an SVG, pointing to a box also reveals the value even when **Color key** is off. Clear **Metadata** to omit the columns, values and key from the figure while keeping them in the browser.

To edit columns while the panel is open, choose **Keep open** and drag the panel aside by its title bar. Click **Retake Screenshot** to capture the changes.

For this example, load the <a href={useBaseUrl('/downloads/dynamic-mm10-signals.json')} download="dynamic-mm10-signals.json">CH12 example hub</a> on mm10. In **Metadata**, add **sample**, **assay** and **mark** in that order. The four tracks share a sample and assay. Each mark uses its signal track’s color. The ruler has no metadata values for these terms, so its boxes are empty.

![Screenshot preview with metadata columns and a color key for four CH12 histone marks](./img/apps-screenshot-metadata.png)

## Export Movie

To share an animation of one track, open the full Browser and [add a dynamic track](../tracks/dynamic-tracks.md#create-a-dynamic-track-from-selected-rows). You can also use a dynamic bedgraph file. The movie includes the visible genomic interval. Other rows and Browser controls stay out of the movie.

1. Zoom to the region of interest and wait for the track to load. Open **Apps** → **Export Movie**.
2. Choose a **Dynamic track**. Play the preview, drag the slider or step between frames. Previewing and exporting work even if the track is paused.
3. Choose **MP4** and the number of **Cycles**, or **GIF** for a continuously looping animation. Adjust **Speed**. Turn off **Include labels** to omit the frame number, sample name and coordinates.
4. Check the output dimensions and duration, then choose **Download MP4** or **Download GIF**. Each export starts at the first frame and keeps the track's vertical orientation. Leave the view unchanged until the download starts.

![Export Movie preview of four mouse histone signals with speed, cycle and label controls](./img/apps-export-movie.png)

The Browser creates the file locally. If MP4 encoding is unavailable in your browser, choose GIF. Each export supports up to 1,000 frames including repeats. Reduce **Cycles** if needed. **Cancel** stops the export without changing the track.

## Fetch Sequence

Use **Apps → Fetch Sequence** to get reference DNA in FASTA format for the current region or a list of regions. Coordinates start at 1 and include both endpoints.

### Reference DNA for a custom genome {#local-reference-for-a-custom-genome}

Under **Reference DNA**, connect a reference to the current custom assembly. Sequence names and lengths must match. If you already connected a reference in **FASTA or sizes**, you can fetch immediately.

- **Choose FASTA** opens a plain FASTA and [builds its index on this device](pick-genome.md#auto-fasta). You can cancel the scan or click **Download .fai** when it finishes. Select the unchanged FASTA and its index together next time to skip the scan.
- For BGZF, select the compressed FASTA, `.fai` and `.gzi` together.
- **Use URL** opens a hosted FASTA. Enter the HTTPS or S3 address and click **Connect reference**. See [index URLs and server setup](pick-genome.md#remote-fasta).

Multi-gigabyte FASTA files are read in small sections. Each index can be up to 32 MiB. [Download the example files and open the assembly](pick-genome.md#local-fasta).

Try **Fetch** at `ctgA:1-40`. For **Batch fetch**, enter `ctgB:1-20` and `ctgA:20-21` on separate lines. The second record should contain `AG`, spanning two lines of the original file.

![Fetch Sequence showing the local reference and both example results](./img/local-fasta-fetch.png)

For automatic reconnection, choose **Use URL**, enter a public address, check **[Remember this public FASTA](pick-genome.md#remember-fasta)** and click **Connect reference**. Expand the host name to check the saved addresses.

![Fetch Sequence with a saved FASTA, Download genome JSON and Forget saved link](./img/remember-saved.png)

- **Download genome JSON** saves a copy of the assembly with a ruler and its public reference links. Use **Tracks → [Save Genome Project](pick-genome.md#genome-project)** to include searchable gene tracks and optionally a small local FASTA.
- **Replace files** and **Use URL** let you switch temporarily. A failed replacement leaves the current reference in place. Only checking **Remember this public FASTA** replaces the saved link.
- **Detach** clears the current results and disconnects the FASTA. **Reconnect** restores the saved reference. **Forget saved link** removes it from this device.
- **Tracks → [Remember Local Files](pick-genome.md#remember-local-files)** can reopen a local FASTA for this session, including one from a project ZIP. It takes precedence over the saved public reference. Otherwise, reopen the ZIP or choose the local files again. Reconnect temporary URLs manually.

### Sequence of the current view

1. Zoom to a single interval on one chromosome. For best performance, keep the view to 10 kb or less. Try `chr4:73404001-73404600` on hg38.
2. Open **Apps → Fetch Sequence** and check the coordinates under **Current region**.
3. Click **Fetch**. The example returns 600 bases. Click **Copy** to copy the FASTA header and sequence, or **Clear** to remove the result.

![A 600 bp FASTA record for the current region on chromosome 4](./img/apps-fetch-sequence.png)

### Sequences of a list of regions

1. Under **List of regions**, replace the sample text with up to 100 regions, one per line. Try these two regions on hg38.

   ```text
   chr12:6534300-6534520
   chr17:7687480-7687560
   ```

2. Click **Batch fetch**. The records appear in input order. The first contains 221 bases and the second contains 81.
3. Click **Copy** to copy the complete FASTA records. **Reset** clears the input box and leaves the previous results visible until you fetch again.

![Two FASTA records for the chromosome 12 and chromosome 17 regions](./img/apps-fetch-sequence-batch.png)

:::note
**Batch fetch** skips invalid regions, intervals extending past a chromosome boundary, regions longer than 10 kb and any region whose full sequence it cannot retrieve. The panel lists each skipped line and the reason. Skipped lines have no entry in the FASTA output. Correct those lines or split long regions into shorter intervals, then fetch again.
:::
