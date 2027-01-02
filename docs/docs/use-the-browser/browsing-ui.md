---
sidebar_position: 2
---

# Browsing the genome

To follow the first example, open **Human hg38** at `chr7:27100000-27250000`. This region contains the HOXA gene cluster.

## Layout

![The hg38 HOXA cluster with the navigator, toolbar, RefSeq, GENCODE, MANE and RepeatMasker tracks](./img/browsing-ui-overview.png)

1. **Top bar.** On small screens, open **Menu** to find the controls after the region button.
   - The back arrow and Browser logo return you to the start page.
   - The genome button (here **Human hg38**) opens the [genome picker](pick-genome.md#switch-to-another-genome).
   - The region button (here `chr7:27100000-27250000`) opens **Find a region** to [jump to a gene, SNP or region](#jump-to-a-gene-snp-or-region).
   - [Tracks](tracks-menu.md) and [Apps](apps.md) open their respective menus.
   - [Settings, Share and Help](share-settings-help.md) sit beside the theme switch.
   - **Sessions** lets you [reopen a local view, save online or download a file](manage-sessions.md#where-is-my-session). A cloud icon means the view is linked to an online session. Choose **Update online** to send your changes. If signed in, use **My sessions**.
2. **Genome navigator.** The chromosome ideogram with its bands and a coordinate scale. A thin green line or box marks the region shown in the tracks. See [Genome navigator](#genome-navigator).
3. **Tool bar.** Tools to move, zoom, reorder and highlight, undo and redo, the size of the current view, and the **Metadata** button. See [Tool bar](#tool-bar).
4. **Track legends.** Hover over a shortened name to read it in full. The smaller count below the name shows how many items are hidden at this zoom level. On short tracks the count appears as `+N` beside the name. Click it for details, or zoom in to see more items. Adjust the label width in [Settings](share-settings-help.md#settings).
5. **Track area.** The data. Right-click a track to open its menu, where you change its color, height, display mode and other options (see [Tracks menu](tracks-menu.md)).

Read the scale beside **Metadata** from left to right. In this example, `150.0 Kb · 1119 px · 134 bp/px` means that 150 kilobases span 1,119 pixels, or about 134 bases per pixel. Zooming in shows fewer bases per pixel.

## Work with panels

Click a menu to open a floating panel. Drag its title bar to move it or its bottom-right corner to resize it. Click outside the panel to dismiss it. Press **Esc** or click **×** to close it even when it stays open.

- **Keep open** lets you click the tracks while the panel floats above them. Select it again to turn it off. Opening another menu resets this choice.
- **Dock right** places **Find a region** or a page inside **Tracks** beside the data. The tracks resize to fit. You can jump between genes or add tracks while keeping the panel in view.
- **Undock** brings the panel back to its floating position with your input and **Keep open** choice intact. Use the back arrow in a Tracks page to return to the floating menu.

Docking is available in the standalone Browser at widths of 960 pixels or more. On smaller screens and in embedded viewers, use **Keep open**.

![The hg38 tracks beside a docked Find a region panel](./img/browsing-ui-dock.png)

## Jump to a gene, SNP or region

Click the coordinates in the top bar to open **Find a region**. On hg38 you can search by gene, SNP or coordinates. Drag the lower-right corner to see more annotation tabs at once.

![Find a region on hg38 with GENCODE v50 selected and five other annotation tabs](./img/browsing-ui-regions-panel.png)

If **Highlight search** is checked, the region you jump to is also highlighted (see [Highlight regions](#highlight-regions)).

### Gene search

Type a gene symbol such as `TP53`. Suggestions appear after three characters. Press **Enter** for shorter symbols.

On hg38, **GENCODE v50** opens first. You can search its index even when the track is absent from the view. To display it, open **Tracks → Annotation Tracks**, find **hg38** and add **GENCODE v50** under **Genes**. Use the RefSeq, GENCODE or MANE tabs to search individual files. The **Reference genes** tab searches the [original hg38 gene sets](../tracks/api-tracks.md#gene-annotation-tracks) together.

For other genomes, the first searchable [refBed](../tracks/searchable-refbed.md) or [bigGenePred](../tracks/file-tracks.md#biggenepred) track in the annotation catalog opens by default. If there is no preferred index, a built-in genome with a configured `geneAnnotation` track opens **Reference genes**. A genome with only indexed files shows just those files.

If you see **Gene search is unavailable**, you can still enter coordinates in **Region search**. You can [build a local gene track](../tracks/searchable-refbed.md#builder) from GTF or GFF3. Alternatively, add a searchable [refBed](../tracks/searchable-refbed.md#remote) or [bigGenePred](../tracks/file-tracks.md#biggenepred) track for this assembly to enable search. A failed download shows **Retry** instead.

Choose another annotation tab to search the same text in that release. Only the first configured index loads in the background. Other files load when you select their tabs. Use the scroll buttons to see more tabs, or use the left and right arrow keys and press **Enter** to activate one. Switching from a file to **Reference genes** clears the input to keep file queries local.

If an annotation has changed at the same URL, choose its tab and click **Reload index** (↻ in narrow panels) to update the search while keeping your query. To refresh the drawing as well, right-click the track and choose [Reload track](../tracks/searchable-refbed.md#refresh).

![TP53 and other matches in the selected GENCODE annotation](./img/browsing-ui-gene-suggestions.png)

You can search refBed tracks by symbol, transcript ID or an available gene ID, with or without a version suffix. For example, try `ENST00000269305.9` or `ENSG00000141510` in GENCODE v50 on hg38. Choose a result to see its transcripts. Distinct loci, such as `SHOX` on X and Y, appear separately. When comparing releases, EG3 keeps the transcript view open if the other annotation has a single matching locus.

The heading counts all isoforms. The list starts with up to 30. Scroll to **Show more isoforms** to load the next group. The number in parentheses tells you how many remain.

The small diagrams share a scale within each chromosome. Hover over a transcript or move to it with the keyboard to see its structure in detail. Thick blue blocks show coding sequence, thin teal blocks show untranslated or noncoding sequence, and arrows indicate the strand.

![GENCODE v50 previews ENST00000269305.9 and offers Show more isoforms (10) below the first 30 of 40 TP53 transcripts](./img/browsing-ui-gene-isoforms.png)

Click a transcript row to go to its exact coordinates. With **Highlight search** checked, choosing `ENST00000269305.9` highlights `chr17:7668421-7687490`. Only the ruler and GENCODE v50 track are shown below. To see more transcript rows on the track itself, right-click the track and increase **Max rows**. This setting leaves the search list unchanged.

![The TP53 transcript interval highlighted across the hg38 ruler and GENCODE v50](./img/browsing-ui-gene-result.png)

### SNP search

In **Find a region**, enter a variant ID such as `rs7412` and press **Enter** or click **Go**. Click a location to jump to it. Select **Other IDs** to see synonyms. **Highlight search** also works for SNPs.

![The hg38 SNP search showing rs7412 on GRCh38](./img/browsing-ui-snp.png)

The Browser uses [Ensembl](https://rest.ensembl.org/documentation/info/variation_id) and shows only locations on the configured assembly. The same ID can have different coordinates on different assemblies. For example, `rs7412` maps to `chr19:44908822-44908822` on hg38 and `chr19:45412079-45412079` on hg19.

The default genomes with SNP search are **hg38** and **hg19**. The field is hidden when the genome has no [SNP search configuration](../genomehub.md#snp-search). This includes the human T2T assemblies. Gene search and region search work independently.

### Region search

Click the blue coordinates at the top of **Find a region** to copy the current position. To go to another region, enter coordinates in **Region search** and press **Enter** or click **Go**. The Browser uses one-based positions and includes both endpoints. These three entries open the same region.

- `chr6:52258852-52260880`
- `chr6:52,258,852-52,260,880`
- `chr6 52258852 52260880`

You can also open the Browser directly at a region with a link such as `?genome=hg38&position=chr7:27100000-27250000`. See [URL parameters](../url-params.md).

## Genome navigator

The genome navigator shows a larger part of the genome around the current region.

- **Drag with the left mouse button** across the navigator to select a region. The tracks jump to it when you release the button.
- **Drag with the right mouse button** to slide the navigator along the genome without changing the tracks.
- **Turn the mouse wheel** over the navigator to zoom the navigator in or out. This also does not change the tracks.
- If the current region is outside the part shown in the navigator, an arrow labeled **GOTO** at its edge brings it back into view.

To leave more room for tracks, hide the navigator with **Genome navigator** in [Settings](share-settings-help.md#settings).

## Tool bar

![The toolbar with Drag active, followed by Reorder, Zoom, Highlight and Reorder many](./img/browsing-ui-toolbar.png)

The blue button shows what dragging in the tracks will do. Click the same button again or press Esc to clear it. To move along the genome again, choose **Drag** or press **Alt+H**.

The tools keep their usual order. On smaller screens, some labels give way to icons. Point at a button to see its action and [keyboard shortcut](#keyboard-shortcuts), where available.

| Control | What it does |
| --- | --- |
| Check box | Select or clear all tracks. A dash means some tracks are selected. |
| Drag (hand) | Move along the genome by dragging left or right. This is the starting mode. |
| Reorder (up and down arrows) | Drag a track to a new position. |
| Zoom (magnifier) | Drag across a region to zoom in on it. |
| Highlight (marker) | Drag across a region to mark it in every track. |
| Reorder many (list with arrow) | Open a panel to rearrange several tracks. |
| ◀ and ▶ | Pan one screen to the left or right. |
| +5, +1, +⅓ | Zoom in to one fifth, one half or two thirds of the current span. |
| −⅓, −1, −5 | Increase the span by a third, double it or show five times as much. |
| Undo and Redo (curved arrows) | Step back or forward through changes. |
| History (book) | [Return to an earlier view](#undo-redo-and-history). |
| Highlight list (lightning bolt) | [Find or edit highlighted regions](#highlight-regions). |

The scale beside **Metadata** shows the genomic span and how many bases each pixel represents. Point at the scale to check the view width in pixels. You can hide the tool bar in [Settings](share-settings-help.md#settings).

### On a phone or tablet

- With **Drag** selected, swipe left or right over the tracks to pan. Swipe across the chromosome navigator to jump to a region.
- Tap **Zoom** or **Highlight**, then slide one finger across a track to select the interval. You can still scroll vertically through the tracks. Pinching changes the page magnification.
- Tap **Reorder** and drag a plot up or down to move its track. Swipe vertically over the labels to scroll without moving a track.
- Tap **Done** to return to **Drag**. This keeps the changes you made.

### Reorder tracks

With the reorder tool, drag a track up or down and release it where it should go.

To move many tracks at once, click **Reorder many**. The panel lists all tracks with their type. Drag the dotted handles to put the tracks in order, then choose **Apply**. The **Columns** slider spreads the list over several columns, which helps when there are many tracks.

To move a group by label, assay or tissue, open [**Tracks → Track List**](tracks-menu.md#track-list), search, then choose **Select matches**. Use the arrows to move the group in one step.

![Reorder Tracks with drag handles for the five default hg38 tracks and an Apply button](./img/browsing-ui-reorder-many.png)

## Highlight regions

To highlight a region, select **Highlight** and drag across the region in the track area. The region gets a light blue background in all tracks. A search with **Highlight search** checked also adds a highlight (see [Jump to a gene, SNP or region](#jump-to-a-gene-snp-or-region)).

![A blue band marks part of the HOXA cluster across all five tracks](./img/browsing-ui-highlight.png)

Click **Highlight list** (the lightning bolt) to manage highlights. Click a color box to change a highlight’s color. Choose **Jump** to return to the interval, or **Hide** and **Show** to toggle its visibility. **Delete** removes one highlight. **Remove all** removes every highlight.

![Highlights lists the selected chromosome 7 interval with its color and Delete, Hide and Jump controls](./img/browsing-ui-highlight-list.png)

## Undo, redo and history

Use **Undo** and **Redo** to step through changes such as moving to a new region or adding, removing or reordering tracks. Click **History** to see the region and track count for each step. Look for **Current** to locate your present view, **Go back** for earlier steps or **Go forward** for steps you undid.

Click **Select** beside a step to return to it. **Clear History** empties the list. The browser keeps the last 20 steps and starts a new history when you open another session or genome.

![Operation History with earlier steps, the current view and an undone zoom available under Go forward](./img/browsing-ui-history.png)

## Keyboard shortcuts

To try a keyboard-only route from the home page, use **Tab** to move forward and **Shift+Tab** to move back.

1. In **Search for a genome**, type `hg38`. Tab to the **hg38** result and press **Enter**. Focus moves to the coordinates in the top bar. Press **Enter** again to open **Find a region**.
2. Type `TP53`. Use **↑** and **↓** to choose a matching gene and **Enter** to see its transcripts. **Tab** skips the suggestions and moves through the annotation controls. Tab to a transcript to preview it, then press **Enter** to jump. To dismiss suggestions or transcripts while typing, press **Esc** in the gene field. Press **Esc** again to close the panel.
3. From the coordinates, Tab to **Tracks**. On narrow screens, open **Menu** first. Choose **Annotation Tracks**, Tab to the filter and type a track name. Tab to **Add** and press **Enter**. Focus stays on **Added** so you can confirm the change. Tab continues to the next available action.

| Keys | Action |
| --- | --- |
| Alt+H or Alt+D | Drag tool |
| Alt+R or Alt+S | Reorder tool |
| Alt+M | Select a region to zoom in |
| Alt+N | Highlight tool |
| Alt+G | Reorder many tracks |
| Alt+U | Open the highlight list |
| Alt+Z or Alt+X | Pan left or right |
| Alt+I or Alt+O | Zoom in or out |
| Esc | Close open panels and clear the selected tool |

On a Mac, use **Option** for **Alt**. To deselect a tool, press its shortcut again. **Alt+G** and **Alt+U** require the tool bar to be visible.

## Select tracks

Selected tracks have a yellow legend, and the options you choose in the right-click menu apply to all of them.

- Hold Shift and click tracks to select several of them.
- Use the check box at the left of the tool bar to select or deselect all tracks.
- Click a metadata color box to select all tracks with the same value (see below).

For a HiC, longrange or bigInteract track, right-click a single row to open [Circlet or Chord view](../tracks/interaction-views.md). Select **Keep open** to follow the browser as you zoom.

To play the selected rows in order, right-click one and [create a dynamic track](../tracks/dynamic-tracks.md#create-a-dynamic-track-from-selected-rows).

## Metadata

Use metadata to find tracks from the same sample or assay and select them together. To follow this example, open the [mouse example data hub](../datahub/example_datahub.md) on **mm10** at `chr6:52140000-52280000`. Its two bigWig tracks share the sample `bone` and have different assays, `MeDIP` and `MRE`.

Click **Metadata** in the tool bar. Under **Suggested terms**, click **Add** beside **Track type**, **sample** and **assay**. Each term adds a column at the right of the tracks. To hide a column, click **Remove** beside it under **Current terms**.

![The Metadata menu offers Track type, sample and assay, with a form for a custom term](./img/browsing-ui-metadata-menu.png)

Point at a colored box to see its term and value. Both bigWig rows have the same color in the **sample** column. The **assay** column shows different colors.

![Hovering over the first bigWig track’s assay box shows MeDIP](./img/browsing-ui-metadata-boxes.png)

Click either **sample** box to select both bigWig tracks. Their labels turn yellow. Click the same box again to clear the selection.

![The MeDIP and MRE tracks selected together by their shared sample](./img/browsing-ui-metadata-selected.png)

To select just one assay, click the **assay** column heading and choose **MeDIP** or **MRE**.

![The assay column menu lists MeDIP and MRE](./img/browsing-ui-metadata-values.png)

To add your own term, open **Metadata** and enter a **Term name** and an optional **Value** under **Custom term**. Click **Add**, check the tracks the term applies to and click **Confirm**. To discard the new term while choosing tracks, click **Cancel** or press **Esc**.
