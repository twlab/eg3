---
sidebar_position: 2
---

# Browsing the genome

This page describes the main window of the Browser once a genome is open, and how to move around the genome.

## Layout

![The main window of the Browser](./img/browsing-ui-overview.png)

1. **Top bar.** On small screens, open **Menu** to find the controls after the region button.
   - The back arrow and Browser logo return you to the start page.
   - The genome button (here **Human/hg38**) opens the [genome picker](pick-genome.md#switch-to-another-genome).
   - The region button (here `chr7:27099999-27250000`) opens **Find a region** to [jump to a gene, SNP or region](#jump-to-a-gene-snp-or-region).
   - [Tracks](tracks-menu.md) and [Apps](apps.md) open their respective menus.
   - [Settings, Share and Help](share-settings-help.md) sit beside the theme switch.
   - **Sessions** opens the [session panel](manage-sessions.md). The folder icon changes to a cloud for linked online sessions. If you sign in, use **My sessions** to manage your views.
2. **Genome navigator.** The chromosome ideogram with its bands and a coordinate scale. A thin green line or box marks the region shown in the tracks. See [Genome navigator](#genome-navigator).
3. **Tool bar.** Tools to move, zoom, reorder and highlight, undo and redo, the size of the current view, and the **Metadata** button. See [Tool bar](#tool-bar).
4. **Track legends.** The name of each track. Their width can be changed in [Settings](share-settings-help.md#settings).
5. **Track area.** The data. Right-click a track to open its menu, where you change its color, height, display mode and other options (see [Tracks menu](tracks-menu.md)).

The text in the tool bar, for example `150.0 Kb in 1124px, 1px equals 133 bp`, gives the size of the region shown, the width of the track area in pixels, and how many base pairs one pixel covers.

## Work with panels

Click a menu to open a floating panel. Drag its title bar to move it or its bottom-right corner to resize it. Click outside the panel to dismiss it. Press **Esc** or click **×** to close it even when it stays open.

- **Keep open** lets you click the tracks while the panel floats above them. Select it again to turn it off. Opening another menu resets this choice.
- **Dock right** places **Find a region** or a page inside **Tracks** beside the data. The tracks resize to fit. You can jump between genes or add tracks while keeping the panel in view.
- **Undock** brings the panel back to its floating position with your input and **Keep open** choice intact. Use the back arrow in a Tracks page to return to the floating menu.

Docking is available in the standalone Browser at widths of 960 pixels or more. On smaller screens and in embedded viewers, use **Keep open**.

![The hg38 tracks beside a docked Find a region panel](./img/browsing-ui-dock.png)

## Jump to a gene, SNP or region

Click the region button in the top bar to open the **Find a region** panel. It has three ways to go to a place in the genome.

![Find a region with Keep open and Dock right in the title bar](./img/browsing-ui-regions-panel.png)

If **Highlight search** is checked, the region you jump to is also highlighted (see [Highlight regions](#highlight-regions)).

### Gene search

Type a gene symbol such as `TP53`. Suggestions appear after three characters. Press **Enter** for shorter symbols.

On hg38, **GENCODE v50** opens first. You can search it while it is hidden. To display it, open **Tracks → Annotation Tracks**, expand **hg38** and add **GENCODE v50** under **Genes**. The **Reference genes** tab searches the [original hg38 gene sets](../tracks/api-tracks.md#gene-annotation-tracks) together.

For other genomes, the first searchable [refBed](../tracks/searchable-refbed.md) or [bigGenePred](../tracks/file-tracks.md#biggenepred) track in the annotation catalog opens by default. If there is no preferred index, a built-in genome with a configured `geneAnnotation` track opens **Reference genes**. A genome with only indexed files shows just those files.

If you see **Gene search is unavailable**, you can still enter coordinates in **Region search**. Add a searchable [refBed](../tracks/searchable-refbed.md#remote) or [bigGenePred](../tracks/file-tracks.md#biggenepred) track for this assembly to enable search. A failed download shows **Retry** instead.

Choose another annotation tab to search the same text in that release. Only the first configured index loads in the background. Other files load when you select their tabs. Use the scroll buttons to see more tabs, or use the left and right arrow keys and press **Enter** to activate one. Switching from a file to **Reference genes** clears the input to keep file queries local.

If an annotation has changed at the same URL, choose its tab and click **Reload index** to update the search while keeping your query. To refresh the drawing as well, right-click the track and choose [Reload track](../tracks/searchable-refbed.md#refresh).

![TP53 and other matches in the selected GENCODE annotation](./img/browsing-ui-gene-suggestions.png)

You can search refBed tracks by symbol, transcript ID or an available gene ID, with or without a version suffix. For example, try `ENST00000269305.9` or `ENSG00000141510` in GENCODE v50 on hg38. Choose a result to see its transcripts. Distinct loci, such as `SHOX` on X and Y, appear separately. When comparing releases, EG3 keeps the transcript view open if the other annotation has a single matching locus.

The small diagrams share a scale within each chromosome. Hover over a transcript or move to it with the keyboard to see its structure in detail. Thick blue blocks show coding sequence, thin teal blocks show untranslated or noncoding sequence, and arrows indicate the strand.

![The GENCODE v50 transcript list and detailed TP53 preview](./img/browsing-ui-gene-isoforms.png)

Click a transcript to go to its exact coordinates. Here **Highlight search** is checked and the view shows `ENST00000269305.9` on chromosome 17. To see additional transcript rows, right-click the track and increase **Max rows**.

![The view after a gene search with highlighting](./img/browsing-ui-gene-result.png)

### SNP search

In **Find a region**, enter a variant ID such as `rs7412` and press **Enter** or click **Go**. Click a location to jump to it. Select **Other IDs** to see synonyms. **Highlight search** also works for SNPs.

![The hg38 SNP search showing rs7412 on GRCh38](./img/browsing-ui-snp.png)

The Browser uses [Ensembl](https://rest.ensembl.org/documentation/info/variation_id) and shows only locations on the configured assembly. The same ID can have different coordinates on different assemblies. For example, `rs7412` maps to `chr19:44908822-44908822` on hg38 and `chr19:45412079-45412079` on hg19.

The default genomes with SNP search are **hg38** and **hg19**. The field is hidden when the genome has no [SNP search configuration](../genomehub.md#snp-search). This includes the human T2T assemblies. Gene search and region search work independently.

### Region search

Under **REGION SEARCH**, the current region is shown in blue; click it to copy it. To go to another region, type its coordinates in the box and press Enter or click **Go**. Both `chr6:52258852-52260880` and `chr6 52258852 52260880` work.

:::note
Type the coordinates without commas: `chr6:52,258,852-52,260,880` is not understood. Always give a start and an end.
:::

You can also open the Browser directly at a region with a link such as `?genome=hg38&position=chr7:27100000-27250000`. See [URL parameters](../url-params.md).

## Genome navigator

The genome navigator shows a larger part of the genome around the current region.

- **Drag with the left mouse button** across the navigator to select a region. The tracks jump to it when you release the button.
- **Drag with the right mouse button** to slide the navigator along the genome without changing the tracks.
- **Turn the mouse wheel** over the navigator to zoom the navigator in or out. This also does not change the tracks.
- If the current region is outside the part shown in the navigator, an arrow labeled **GOTO** at its edge brings it back into view.

To leave more room for tracks, hide the navigator with **Genome navigator** in [Settings](share-settings-help.md#settings).

## Tool bar

![The tool bar](./img/browsing-ui-toolbar.png)

From left to right:

| Button | Name (shown when you point at it) | What it does |
| --- | --- | --- |
| check box | Select All/None tracks | Selects or deselects all tracks. |
| ✋ | Drag tool | Drag the tracks left or right to move along the genome. Selected when the Browser opens. |
| 🔀 | Reorder tool | Drag a track up or down to change the order of tracks. |
| ⬚🔍+ | Zoom-in tool | Drag across a region in the tracks to zoom in on it. |
| ⛅ | Highlight tool | Drag across a region in the tracks to highlight it. |
| 🔃 | Re-order Many | Opens a list of all tracks to reorder many at once. |
| ◀ / ▶ | Pan left / Pan right | Moves one full screen to the left or right. |
| +5, +1, +⅓ | Zoom in 5x, 1x, ⅓ | Zooms in: the region shown becomes 5 times, 2 times or 1.5 times smaller. |
| -⅓, -1, -5 | Zoom out ⅓, 1x, 5x | Zooms out: the region shown becomes 4/3, 2 or 5 times larger. |
| ⟲ / ⟳ | Undo / Redo | Undoes or redoes the last change. |
| 📗 | Operation history | Lists recent changes (see [Undo, redo and history](#undo-redo-and-history)). |
| ⚡ | Highlight list | Lists the highlighted regions (see [Highlight regions](#highlight-regions)). |

The drag, reorder, zoom-in and highlight tools are modes: the selected one has a blue background and stays selected until you choose another. While the reorder, zoom-in or highlight tool is selected, a label next to the pointer names the tool. Click the selected tool again, or press Esc, to deselect it.

:::tip
When no tool is selected, dragging in the track area does nothing. Click ✋ or press Alt+H to get the drag tool back.
:::

The whole tool bar can be hidden with **Toolbar** in [Settings](share-settings-help.md#settings).

### Reorder tracks

With the reorder tool, drag a track up or down and release it where it should go.

To move many tracks at once, click **Re-order Many**. The panel lists all tracks with their type. Drag and drop them into the order you want, then click **Apply**. The **Columns** slider spreads the list over several columns, which helps when there are many tracks.

![The Re-order Many panel](./img/browsing-ui-reorder-many.png)

## Highlight regions

To highlight a region, select the highlight tool (⛅) and drag across the region in the track area. The region gets a light blue background in all tracks. A search with **Highlight search** checked also adds a highlight (see [Jump to a gene, SNP or region](#jump-to-a-gene-snp-or-region)).

![A highlighted region](./img/browsing-ui-highlight.png)

Click **Highlight list** (⚡) to see all highlights. For each highlight you can:

- click the color box to choose another color;
- **Delete** it;
- **Hide** it (and **Show** it again) without deleting it;
- **Jump** to its region.

**Remove all** deletes all highlights.

![The Highlights panel](./img/browsing-ui-highlight-list.png)

## Undo, redo and history

Moving to another region, adding, removing or reordering tracks, and other changes to the view can be undone with **Undo** (⟲) and redone with **Redo** (⟳). **Operation history** (📗) lists the steps, each with its region and number of tracks: **Go back** for earlier steps, **Current** for the present view and **Go forward** for steps you undid. Click **Select** next to a step to return to it. **Clear History** empties the list. The history keeps the last 20 steps and starts again when you open another session or genome.

![The Operation History panel](./img/browsing-ui-history.png)

## Keyboard shortcuts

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

## Metadata

Tracks can carry metadata, such as the sample or the assay, usually given in a [data hub](../datahub/datahub.md). The Browser can show it as columns of colored boxes at the right of the tracks, so that tracks with the same value have the same color.

Click **Metadata** in the tool bar to choose the columns. **CURRENT TERMS** lists the columns shown; click **×** to remove one. **SUGGESTED TERMS** lists the metadata found in your tracks, plus **Track type**; click **+** to add one. Under **CUSTOM TERM** you can make up your own term: type a **Term name** and an optional **Value**, click **+**, check the tracks it applies to, and click **Confirm**.

![The Metadata menu](./img/browsing-ui-metadata-menu.png)

In this example (mouse `mm10`, with two bigWig tracks from a data hub), the terms **Track type**, **sample** and **assay** were added. Point at a box to see its term and value:

![Metadata color boxes](./img/browsing-ui-metadata-boxes.png)

Click a box to select all tracks with the same value, and click it again to deselect them. Here, clicking the **assay** box of the MeDIP track selected that track:

![Tracks selected with a metadata color box](./img/browsing-ui-metadata-selected.png)

You can also click a term name at the top of a column. A list of its values opens; click a value to select the tracks that have it.

![The values of a metadata term](./img/browsing-ui-metadata-values.png)
