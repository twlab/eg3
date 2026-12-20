---
sidebar_position: 4
---

# Apps

Open **Apps** in the top bar and choose a tool. Use the back arrow to return to the list of apps. Select [**Keep open**](browsing-ui.md#work-with-panels) to work with the tracks while the panel is open. Press **Esc** or click **×** to close it.

![The Apps panel](./img/apps-menu.png)

Some examples below show an earlier panel layout. The instructions use the current control names.

- [Region Set View](#region-set-view) displays genes or regions side by side.
- [Gene Plot](#gene-plot) summarizes a numerical track over a gene or region set.
- [Scatter Plot](#scatter-plot) compares two numerical tracks over a gene or region set.
- [Session](#session) lets guests save, share and load sessions.
- [Go Live](./share-settings-help.md#go-live) lets a presenter share a view with read-only followers. Signed-in hosts can also [collaborate on tracks](./share-settings-help.md#collaborate-on-tracks) with approved editors.
- [Screenshot](#screenshot) exports selected tracks as SVG, PDF or high-resolution PNG.
- [Export Movie](#export-movie) saves a dynamic track as MP4 or animated GIF.
- [Fetch Sequence](#fetch-sequence) retrieves the genomic sequence of the current view or a list of regions.

## Region Set View

A region set is a list of genes and/or genomic regions. The Browser can show all the regions of a set next to each other in one view, so you can compare the same tracks across many loci at once. Region sets are also the input of [Gene Plot](#gene-plot) and [Scatter Plot](#scatter-plot). They are kept in the current session.

### Create a set

1. Click **Apps**, then **Region Set View**, then **Add New Set**.
2. Choose a **Gene source**. The first source matches the first tab in Gene search. For example, hg38 starts with GENCODE v50. You can also choose another indexed track or **Reference genes** where available.
3. Enter one exact gene symbol, indexed ID or coordinate range per line. You can mix entries. For example, try these three lines with GENCODE v50 on hg38.

   ```text
   TP53
   ENST00000269305
   chr1:345-678
   ```

   ![The Gene source menu and input list for a new hg38 region set](./img/apps-region-set-input.png)

4. Click **Add** and check the locations and strands. The gene symbol gives the whole annotated gene span. The transcript ID gives that transcript’s range. The table shows 1-based positions, just like the search bar. **Clear** empties the text box.

Only the selected source is queried. [Searchable refBed](../tracks/searchable-refbed.md) supports gene and transcript IDs present in the index. Indexed bigGenePred tracks support exact symbols and transcript accessions. **Reference genes** sends names to the gene service. Coordinates work on their own, even on genomes without gene search.

:::tip
If a name matches multiple locations, enter the coordinates of the one you want. If a row fails or duplicates a name, the browser keeps the list for editing and adds none of the rows. **Stop** cancels a pending lookup.
:::

### Edit the set

1. Give the set a **Set name** you can recognize in Gene Plot and Scatter Plot.
2. Under **Add or remove regions**, enter a **Name** and **Locus** and click **Add**. To paste more genes or coordinates, click **Add Multiple** and check the **Gene source** for the new rows. Existing rows keep their saved coordinates. Click a column heading to sort the table or **Delete** to remove a row.
3. Under **Flanking region**, choose **Whole region**, **Region start** or **Region end** from the **Surrounding** menu. Set **Upstream bases** and **Downstream bases** to add sequence on either side. These directions follow each feature’s strand. Check the result in **Coordinates to view**.

The Browser flips features on the negative strand to read from 5′ to 3′. Check **No flip for regions on the negative strand** to keep them in genome orientation.

To compare the promoters of these 12 genes, select **Region start** and set both flanks to 2,000 bases.

![The region set editor with a flanking region of 2 kb around each gene start](./img/apps-region-set-edit.png)

Click **Save changes** to add the set to the list or **Cancel** to discard it.

![A saved region set](./img/apps-region-set-list.png)

Click the pencil icon (**Edit set**) to change a set or the trash icon (**Delete set**) to remove it.

### Enter and exit the region set view

Click **Enter View** next to a set. Its row now shows **Active view**, and **Exit region set view** appears at the top of the panel.

![A region set in use as the current view](./img/apps-region-set-active.png)

Close the panel to see the regions side by side in set order, with their names above the tracks. The box in the top bar shows the span from the first to the last region.

![Twelve promoters viewed side by side](./img/apps-region-set-view.png)

To go back to the normal genome view, open **Apps** > **Region Set View** and click **Exit region set view**.

## Gene Plot

Gene Plot shows the overall signal of a numerical track over a gene or region set. Each region (after flanking, see [Edit the set](#edit-the-set)) is split into the same number of bins, read 5' to 3' relative to its strand, and the track's average value in each bin is computed. Only tracks of type `bigwig` and `bedgraph` that are in the current view can be chosen.

1. Open **Apps** > **Gene Plot**. If you have no region sets, [create one](#create-a-set) in the same panel.
2. Choose your **Region set** and **Numerical track**.
3. Choose a **Plot type** (**Box**, **Line** or **Heatmap**) and set **Data points** to the number of bins per region (50 to 100).
4. Click **Plot**. The plot appears below the controls when the data finish loading.

The **Box** plot shows the distribution of track values across regions in each bin. Use **Box color** to change the color after plotting. Here the H3K4me3 signal peaks at the gene starts, in the middle of the 4 kb windows.

![A gene plot of H3K4me3 over 12 promoters, as box plot](./img/apps-gene-plot-box.png)

The **Line** plot draws one line per region and lists the region names in the legend.

![Gene plot, line plot](./img/apps-gene-plot-line.png)

The **Heatmap** shows one row per region.

![Gene plot, heatmap](./img/apps-gene-plot-heatmap.png)

Changing the plot type redraws the same data. Click **Plot** again after changing the set, track or number of data points. If the plot is wider than the panel, scroll horizontally within the plot to see the labels and controls.

Hover over the plot to show its toolbar at the top right. Click the camera icon (**Download plot**) to save the full plot as SVG. The other icons zoom, pan and reset the axes.

![The plot toolbar with the download button](./img/apps-gene-plot-download.png)

## Scatter Plot

Each point represents one region. Its horizontal and vertical positions show the mean values of the two selected tracks in that region. The plot displays their Pearson correlation as `R`.

1. Open **Apps** > **Scatter Plot**. If needed, [create a region set](#create-a-set) in the same panel.
2. Choose your **Region set**.
3. Choose a bigWig or bedGraph track from the current view for **Numerical track (X-axis)** and another for **Numerical track (Y-axis)**.
4. Set the **Marker size** and **Marker color**.
5. Click **Plot**.

![H3K4me3 against H3K27ac over 12 promoters](./img/apps-scatter-plot.png)

Hover over a point to see its two values and the region name. Click the camera icon on the plot toolbar to download an image.

## Session

Guests can open **Apps** > **Session**. If you are signed in, open [**My sessions**](manage-sessions.md#my-sessions). You can upload a session file or download the current session or its tracks as JSON. Depending on the site, you may also see [Save online](manage-sessions.md#save-online) or [legacy bundle controls](manage-sessions.md#save-a-session-remotely-and-share-it).

![The Session app](./img/apps-session.png)

All of this is described in [Manage sessions](manage-sessions.md).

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

## Export Movie

To share an animation of one track, open the full Browser and [add a dynamic track](../tracks/dynamic-tracks.md#create-a-dynamic-track-from-selected-rows). You can also use a dynamic bedgraph file. The movie includes the visible genomic interval. Other rows and Browser controls stay out of the movie.

1. Zoom to the region of interest and wait for the track to load. Open **Apps** → **Export Movie**.
2. Choose a **Dynamic track**. Play the preview, drag the slider or step between frames. Previewing and exporting work even if the track is paused.
3. Choose **MP4** and the number of **Cycles**, or **GIF** for a continuously looping animation. Adjust **Speed**. Turn off **Include labels** to omit the frame number, sample name and coordinates.
4. Check the output dimensions and duration, then choose **Download MP4** or **Download GIF**. Each export starts at the first frame and keeps the track's vertical orientation. Leave the view unchanged until the download starts.

![Export Movie preview of four mouse histone signals with speed, cycle and label controls](./img/apps-export-movie.png)

The Browser creates the file locally. If MP4 encoding is unavailable in your browser, choose GIF. Each export supports up to 1,000 frames including repeats. Reduce **Cycles** if needed. **Cancel** stops the export without changing the track.

## Fetch Sequence

Fetch Sequence gets the genomic DNA sequence, in FASTA format, of the current view or of a list of regions. It works for genomes that have a sequence file; otherwise it says "Genomic sequence is not added to this genome yet."

### Sequence of the current view

1. Navigate to the region you want. Keep it at 10 kb or less.
2. Click **Apps**, then **Fetch Sequence**. The panel names the current region.
3. Click **Fetch**. The sequence appears below; **Copy** copies it to the clipboard and **Clear** removes it.

![The sequence of a 600 bp region](./img/apps-fetch-sequence.png)

### Sequences of a list of regions

1. In the box below, enter up to 100 coordinates, one per line, for example `chr12:6534300-6534520`. Regions longer than 10 kb are skipped (they come back with an empty sequence).
2. Click **Batch fetch**. Each region is returned as a FASTA record. **Copy** copies them all, and **Reset** empties the box.

![Batch fetch of two regions](./img/apps-fetch-sequence-batch.png)

:::note
The 10 kb limit is only enforced for the list. **Fetch** for the current view also returns longer regions, but a long sequence makes the panel slow to use.
:::
