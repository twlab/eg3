---
sidebar_position: 3
---

# Add and customize tracks

The browser collects data from large consortia such as Roadmap Epigenomics, ENCODE, 4DN and IGVF. These public data are called public tracks, and they are organized into collections called data hubs. Along with the public hubs and tracks, you can add your own tracks and data hubs, from a web server or from your computer, and compare them with the public data.

Tracks are added from the **Tracks** tab of the navigation bar. Once a track is shown, you change its look from its right-click menu.

## The Tracks tab

Click **Tracks** and choose an entry. Use the back arrow to return to the list. Press **Esc** or click **×** to close the panel.

To add several tracks while watching the results, open a page such as **Annotation Tracks** and choose [**Dock right**](browsing-ui.md#work-with-panels) on a wide screen. If you enter a URL in **Remote Tracks**, you can dock or undock without retyping it.

![The Tracks tab](./img/tracks-menu-tab.png)

| Entry | What it does |
| --- | --- |
| **Annotation Tracks** | Add annotation tracks of the current genome (genes, repeats, conservation, etc.). |
| **[Search Public Data](#search-public-data)** | Search WashU and UCSC hubs, their loaded tracks and available ENCODE and 4DN files together. |
| **[Public Data Hubs](#public-data-hubs)** | Search WashU and UCSC hubs for this genome, then search tracks in the hubs you load. |
| **[UCSC Hubs](#ucsc-hubs)** | Search the UCSC public directory or open a hub by URL. |
| **[ENCODE](#encode-and-4dn)** | Search signals, contact maps, peaks and annotations for this assembly. |
| **[4DN](#encode-and-4dn)** | Find contact matrices, compartments, insulation scores and boundaries. |
| **Track Facet Table** | Browse and add the tracks of the hubs you have loaded. |
| **Remote Tracks** | Add a track or a data hub from a URL. |
| **Local Tracks** | View track files from your computer. |
| **[Remember Local Files](pick-genome.md#remember-local-files)** | Reopen selected tracks and reference DNA on this device after refreshing the session. |
| **[Build Gene Track](../tracks/searchable-refbed.md#builder)** | Convert GTF or GFF3 into a searchable refBed track. |
| **[Save Genome Project](./pick-genome.md#genome-project)** | Save a local project or [export a GenomeHub](../genomehub.md#export-from-browser) for hosting on S3 or a web server. Available only on custom genomes. |
| **[Build Data Hub](../datahub/datahub.md#builder)** | Make a WashU hub from URLs, a spreadsheet, tracks in the view or local files. |
| **Local Text Tracks** | View plain-text track files from your computer. |
| **[Track List](#track-list)** | Search, select, reorder, remove or restore tracks in this view. |

### Annotation Tracks

**Annotation Tracks** lists the annotation tracks that come with the current genome. The **Primary** genome opens automatically. Click a genome name to expand or collapse its list. Tracks are grouped by kind, for example Ruler, Genes, Transcription Factor, Variation, RepeatMasker, Conservation, Genome Annotation (CpG islands, GC percent, blacklist), Genome Comparison and Mappability. Use **Search annotations** to filter the list. Your filter stays in place when you collapse a genome.

Click **+ Add** next to a track. A green check mark and **Added** identify visible tracks. On hg38, the initial view includes file-backed RefSeq, GENCODE v47 and MANE v1.4 tracks. You can still choose the older gene tracks. [GENCODE v50](../tracks/searchable-refbed.md) is available in **Find a region** even before you add it to the view.

![The hg38 Genes group with GENCODE v50 available to add and three file-backed tracks already visible](./img/tracks-menu-annotation.png)

If the view also shows a genome comparison track, the annotation tracks of the other (query) genome are listed under their own genome name, so you can add them as well.

### Search Public Data

Open **hg38** and choose **Tracks → Search Public Data**. Type `heart` and press **Enter**, or click the **heart** example. Select a source above the results to narrow the list. **All** shows a few matches from each group.

![Searching for heart on hg38 finds WashU and UCSC hubs and files from 4DN and ENCODE](./img/tracks-public-search.png)

- **WashU** and **UCSC** count hubs. Choose **+ Load** for **Heart Epigenome** or **Browse** for the **Cotney Lab Human Embryonic Heart Hub**. Some WashU hubs display default tracks when loaded.
- **Loaded tracks** searches individual tracks in public hubs you have opened. A track inside an unopened hub can be found after you load that hub. Hubs you open by URL stay in the **Custom** [facet table](#track-facet-table).
- **ENCODE** and **4DN** count files. Try `K562 H3K27ac` or `WTC-11 cardiac`. Each word can match a different field. Check the output and replicate, then click an accession to see its source record or **+ Add** to display the track. **Displayed** means the file is already in the view.

The first search downloads directory and file lists. Your search terms stay in the browser. Later searches reuse the lists while the panel stays open. If a source fails, use its retry button. The other results remain available.

Hub results include assemblies in the current comparison. [ENCODE and 4DN](#encode-and-4dn) depend on the primary assembly. A custom genome does not inherit public catalogs just because its name matches a reference genome.

If your version lacks **Search Public Data**, use the separate [Public Data Hubs](#public-data-hubs), [ENCODE and 4DN](#encode-and-4dn) entries. The separate file pickers also let you filter outputs and select several files at once.

### Public Data Hubs

Open **Tracks → Public Data Hubs**. The **Hubs** tab starts with WashU collections for the current genome. Type `heart` on **hg38** to find **Heart Epigenome** at WashU and the **Cotney Lab Human Embryonic Heart Hub** at UCSC. Choose **All**, **WashU** or **UCSC** to filter the results. When comparing genomes, check the assembly next to each result or in its group heading.

![Searching for heart across the WashU and UCSC directories](./img/tracks-menu-hubs-search-live.png)

The first search requests the [UCSC directory](#ucsc-hubs). The browser matches words locally against hub names, descriptions, assembly IDs and URLs. Your search terms stay in the browser. If UCSC is unavailable, you can still search WashU or click **Retry**. Clear the search to return to WashU collections.

Choose **+ Load** for a WashU hub or **Browse** for a UCSC hub to load its track list. You can then search across those lists in **Loaded tracks**. Individual tracks in unopened hubs are outside this search. [ENCODE and 4DN](#encode-and-4dn) have their own search panels.

#### WashU collections

1. In **Hubs**, search for the collection `tissue and cell` on **hg38**, then choose **WashU**. Click the information icon (ⓘ) for project details.
2. Click **+ Load** beside **Eye Epigenome** and **Heart Epigenome**. A check mark means the track list has loaded. Some hubs also display default tracks.

![WashU tissue and cell atlases on hg38](./img/tracks-menu-hubs-washu.png)

3. Choose **Loaded tracks** and search for `eye ATAC`. Each word can match a different field, including the hub name, assembly, track name, label, file type or sample metadata. Capitalization and word order do not matter. This search includes tracks you can add from WashU hubs you loaded and public [UCSC hubs](#ucsc-hubs) you connected. Hubs opened by URL stay in **Custom**.
4. Click **+ Add** beside **Astrocyte ATAC** to display that track. Clear the search to browse the [facet table](#track-facet-table) by sample and assay. Switch back to **Hubs** to load another collection. Each tab remembers its own search while the panel is open.

![Matching tracks across loaded public hubs](./img/tracks-menu-hubs-search.png)

**SPN Epigenome** is a subset of the larger **BICAN Basal Ganglia** collection. On mm10, those two projects share a listing. Search for **TaRGET-II** on mm10 to filter mouse exposure studies by tissue, assay, exposure, age or sex.

Project availability depends on the genome catalog used by your site. The [WashU catalog](https://github.com/twlab/eg3-genomes) maintains separate lists for each assembly.

### UCSC Hubs

1. Open **hg38** and choose **Tracks → UCSC Hubs**. The browser requests the [public directory](https://genome.ucsc.edu/cgi-bin/hgHubConnect) from the [UCSC API](https://genome.ucsc.edu/goldenPath/help/api.html) when you open this panel.
2. Search for **TOBIAS** by name. You can also search descriptions and assembly IDs. Clear **Current genome only** to see other assemblies. To load one of those hubs, first open a genome it supports.
3. Choose **Browse** next to **TOBIAS footprint prediction**. This loads the track list. You can inspect a hub without downloading its signal or annotation data.

![UCSC public directory for hg38 with names, descriptions and assembly lists](./img/tracks-menu-hubs-ucsc.png)

#### Choose UCSC tracks

1. Expand **TOBIAS footprint scores**. Check **2C** and **8C**. Use the information icon beside a track to check its description, metadata and file URL.
2. Click **Add 2 tracks**. Close the panel or dock it beside the genome to compare the signals. The example shows `chr7:27052000-27340000` on hg38 with other annotations hidden.

![Two footprint scores selected in the TOBIAS hub](./img/tracks-menu-ucsc-picker.png)

![The 2C and 8C bigWig signals displayed on hg38](./img/tracks-menu-ucsc-tracks.png)

For larger hubs, search by sample, group, assay or other metadata. **All** and **None** apply to the matching tracks in a group, including its subgroups. Clearing the search keeps your selections. **Hub defaults** selects tracks based on the hub’s visibility settings when available. Review the selection before clicking **Add**. Tracks already on screen are checked and disabled.

To add more tracks, reopen the hub under **Tracks → Connected UCSC hubs**. **Disconnect hub** removes the listing and its facet table entries. Displayed tracks stay in the session. The list of connected hubs clears when you reload or switch sessions.

#### Connect a UCSC hub by URL

Choose **Tracks → UCSC Hubs → Add hub from URL** or **Tracks → Remote Tracks → Add Data Hubs**. Paste the HTTPS address of a [UCSC track hub](https://genome.ucsc.edu/goldenPath/help/hgTrackHubHelp.html) into **Remote Hub URL** and click **Load Hub**. To try the example above, paste this URL on hg38.

```text
https://s3.mpi-bn.mpg.de/data-tobias-ucsc/hub.txt
```

![Remote Tracks identifies the three UCSC file options below the URL field](./img/tracks-menu-ucsc-url.png)

EG3 reads pasted hubs directly from their hosts. It follows `genomesFile`, the current assembly’s `trackDb` and nested `include` files. Relative paths resolve from the file that declares them. A single-file hub or a `genomes.txt` URL also works. For a standalone `trackDb.txt`, check the current genome yourself because the file may have no assembly declaration. You can also share a [link to the picker’s hub](../url-params.md#hub).

EG3 translates common group, label, color, scale and visibility settings. It skips duplicate files and unsupported entries. Supported formats include bigWig, bigBed, bigNarrowPeak, bigGenePred, bigInteract, Hi-C, BAM and indexed VCF or BED. Specialized UCSC displays may differ.

When you add a track, your browser reads the file directly from its provider. **Metadata only** means all data URLs use HTTP. You can still search the groups and read sample details. Some providers allow the UCSC server to read files but block web browsers. Data and indexes need HTTPS, [CORS and byte-range support](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors). For pasted hubs, all the linked metadata files also need HTTPS and CORS. If the directory is unavailable, use **Retry** or paste a hub URL.

### ENCODE and 4DN

The **Tracks** menu shows **ENCODE** and **4DN** when the primary assembly has a matching collection. Opening one loads only its file list for that assembly. Each ENCODE category loads when you first choose it. You can explore the metadata without loading any track data.

| Collection | Assemblies | Available tracks |
| --- | --- | --- |
| **ENCODE** | hg38, hg19, mm10 | ChIP signals, other signals, contact maps, peaks and annotations |
| **ENCODE** | mm9 | Other signals and contact maps |
| **ENCODE** | dm6, ce11 | ChIP signals, peaks and annotations |
| **4DN** | hg38, mm10, danRer11, dm6, galGal5 | Contact matrices, compartments, insulation scores and boundaries, depending on the experiment |

#### Find an ENCODE signal

1. On **hg38**, open **Tracks → ENCODE → ChIP signals**. Search for `K562 H3K27ac`. The words can match different fields, such as the biosample and target.
2. Narrow the results with **All assays** or **All outputs**. Check the output and replicates to distinguish a signal p-value from fold change over control. Click an accession to inspect the original file record.
3. Check a file, for example `ENCFF094XCU`. You can also choose files on another page or from another ENCODE category before clicking **Add**.

![ENCODE ChIP signals filtered by K562 and H3K27ac on hg38](./img/tracks-encode.png)

#### Compare 4DN files from one experiment

1. On **hg38**, open **Tracks → 4DN**. Search for `WTC-11 cardiac` and look for experiment `4DNESW7WYVHO`. You can also paste that experiment ID directly into the search field.
2. Choose the contact matrix, compartments and boundaries for that experiment. The accession links open [4D Nucleome](https://data.4dnucleome.org/) file records.
3. Click **Add 3 tracks** and close the panel. Try `chr1:1400000-2450000` to compare the signals at the same locus.

![4DN picker showing three files from the same WTC-11 experiment](./img/tracks-4dn.png)

In both pickers, the header checkbox selects only the current page. **Reset filters** preserves checks. **Clear selection** removes pending checks across the picker. Files already displayed are checked and disabled. Add your selections before going back or closing the panel.

The lists are snapshots. The [WashU ENCODE catalog](https://github.com/twlab/eg3-genomes/blob/main/docs/encode.md) matches [IGV metadata](https://github.com/igvteam/igv-data/tree/main/data/encode) to released files in [ENCODE's public bucket](https://registry.opendata.aws/encode-project/). The 4DN picker reads [IGV's assembly lists](https://github.com/igvteam/igv-data/tree/main/data/4dn) directly. Both projects host their own data. For newer studies or other formats, check the original portal and use **Remote Tracks** for supported file types.

### Track Facet Table

The facet table organizes the tracks of the loaded hubs by their metadata. Open **Tracks → Track Facet Table**. **Public** lists WashU and UCSC directory hubs. **Custom** lists remote tracks and hubs opened by URL. You can also reach the table from **Public Data Hubs → Loaded tracks** by clearing the search.

- Choose the metadata shown in rows and columns with the **Row** and **Column** menus (for example Sample and Assay). Choose **Not used** to have no columns.
- Click a `⊞` header (for example **⊞Assay**) to expand it into its values; click `⊟` to collapse it again.
- Click the double arrow between the menus to swap rows and columns.

Each count shows how many tracks are displayed out of the total for that cell. For example, **0/28** means the hub offers 28 tracks and none are displayed. The example below uses a [WashU 4DN hub](https://vizhub.wustl.edu/public/update2025/4dn-GRCh38-mar2025.json) opened by URL on hg38. Choose **Custom** and expand **Assay** to see the different experiments.

![The facet table with assays as rows](./img/tracks-menu-facet-table.png)

Click a count to browse that cell. Search by track name, label, data hub, genome, format, metadata or file accession. Where available, the accession appears below the track name to help distinguish files with the same name. The words can be in any order and can match different fields. For example, `hg38 H3K27ac liver` finds tracks that match all three terms. For a single word with no direct match, the table may offer spelling suggestions marked **Showing similar tracks**.

Search starts on the first page of results. Clear the search to see the whole cell again. Select **+ Add** to display one track or **Add all in page** to add the remaining tracks on the visible page (up to 30). Tracks already in the view are marked **Added**. In a narrow panel the metadata appears under the track name. Choose **Back to facet table** to return to the counts.

![Track table of the ChIP-seq cell](./img/tracks-menu-facet-tracks.png)

### Remote Tracks

**Remote Tracks** adds tracks that you host on a web server. See [file-based tracks](../tracks/file-tracks.md) for supported formats and [CORS setup](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors). The page has two tabs, **Add Tracks** and **Add Data Hubs**.

#### Add a single track

1. On the **Add Tracks** tab, choose the **Track type**. The list shows the track types the browser can display, grouped by kind (numerical, annotation, methylation, interaction, and so on), each with a short description.
2. Paste the address of the file in **File URL**. For types that need an index file (for example bedGraph, bed, methylC, vcf or BAM), an **Index URL** field appears. Fill it in if the index uses a different address from the one the Browser expects. For refBed, see the rules below.
3. Check the **Assembly**. The form selects the current genome. In a comparison view, you can also choose the other genome.
4. Optionally type a **Track label** and **Options** in JSON format, for example `{ "color": "darkgreen", "height": 60 }`. See [track properties](../datahub/track_properties.md) for the options.
5. Click **Add Track**.

To follow the example on hg38, choose **bigWig**, set **Track label** to `phyloP 100-way` and paste this URL into **File URL**.

```text
https://vizhub.wustl.edu/public/hg38/conservation/hg38.phyloP100way.bw
```

![Adding the hg38 phyloP bigWig track from a URL](./img/tracks-menu-remote-track.png)

Choose **Add Same** to add the same track again, or **Add New** to clear the form for another track. The tracks you add this way are also listed in an **Available tracks** facet table at the top of the page (and in **Track Facet Table > Custom**), from which you can add them again later.

#### Add a searchable refBed track

Choose **refBed** under **Annotation** and enter the compressed **File URL**. The two index fields have different roles.

| Field | File | When to leave it blank |
| --- | --- | --- |
| **Index URL** | Tabix coordinates (`.gz.tbi`) | The data URL is a plain path and the index URL is that path followed by `.tbi`. Enter the full URL for a `.csi` index or signed URL. |
| **Gene search index URL** | Names and IDs (`.gz.names.tsv.gz`) | You only want to display the track. |

If you have the data and Tabix files only, [build and host the name index](../tracks/searchable-refbed.md#existing) first. **Use default** fills the URL by appending `.names.tsv.gz` to the data path. It does not create the file. You can also paste the full name index URL.

Check the assembly, click **Add Track** and open the coordinates in the top bar. In **Gene search**, select your track's tab. Tracks with identical data and index URLs share a tab, so the [GENCODE v50 example](../tracks/searchable-refbed.md#remote) uses the existing tab on hg38.

![Remote Tracks with the optional gene search index filled in for hg38 GENCODE v50](../tracks/img/file-tracks-refbed-search.png)

#### Add a bigGenePred track

Choose **bigGenePred** under **Annotation** and enter the `.bb` URL. For search, supply the matching **Trix gene search URL** (`.ix`). See [bigGenePred](../tracks/file-tracks.md#biggenepred) for the index requirements and an example.

#### Add a data hub

The **Remote Hub URL** field accepts both [UCSC hubs](#connect-a-ucsc-hub-by-url) and [WashU JSON hubs](../datahub/datahub.md). For a WashU hub, follow these steps.

1. On the **Add Data Hubs** tab, paste the address of the hub file in **Remote Hub URL**.
2. Click **Load Hub**.

You can also select or drop a JSON file from your computer on **Upload Hub File**. Use full file URLs in an uploaded hub. Try the [downloadable GENCODE v50 hub](../tracks/searchable-refbed.md#hub) on hg38.

WashU tracks that have `"showOnHubLoad": true` are displayed at once. All the tracks of the hub are listed in the **Available tracks** facet table at the top of the page (and in **Track Facet Table > Custom**), where you can add the others. In the example below, the hub `https://vizhub.wustl.edu/public/hg38/roadmap_hmm.json` has 352 chromatin-state tracks, 3 of which are displayed when the hub is loaded.

![The Roadmap hub under Available tracks shows 3 of 352 tracks displayed](./img/tracks-menu-remote-hub.png)

If the data files themselves are on your computer, use [Local Tracks](../tracks/local-tracks.md).

### Local Tracks

**Local Tracks** shows track files that are on your computer, without uploading them anywhere. On the **Add Local Track** tab you choose a track type and select the files; on the **Add Local Hub** tab you select a folder (or a set of files) that contains a `hub.config.json` file describing the tracks. See [Local tracks](../tracks/local-tracks.md) for details.

### Build Gene Track

Select GTF or GFF3, or choose **Try an example**. Preview a transcript, download all three files in one ZIP and add the track to your view. You can also [replace an existing local gene track](../tracks/searchable-refbed.md#replace-local). See [Build a searchable track in the Browser](../tracks/searchable-refbed.md#builder).

### Build Data Hub

Choose which tracks open together, edit their labels and colors, then load the hub or download the JSON. [Build a data hub](../datahub/datahub.md#builder) walks through an hg38 example with downloadable Excel, CSV and TSV files.

### Local Text Tracks

**Local Text Tracks** shows plain-text files (bed, bedGraph, long-range interactions, etc.) from your computer, without converting them to an indexed or binary format first. See [Local text tracks](../tracks/text-tracks.md) for the supported formats.

### Track List

Open **Tracks → Track List** to manage the tracks in your current view. Choose **Dock right** on a wide screen to watch the browser update as you work.

1. **Find tracks.** Search both tables by label, name, track type, hub, genome, accession or metadata. For example, enter `heart ATAC` to find tracks with both words, even if one is the tissue and the other is the assay. To find new tracks, use [Public Data Hubs](#public-data-hubs).
2. **Select rows.** Check individual labels or choose **Select matches**. When the search is empty, **Select all** checks the whole view. You can also Shift-click tracks in the browser before opening the list.
3. **Move or remove.** The single arrows move the checked rows one position in the full view. The double arrows move them to the top or bottom, preserving their order. **Remove** takes the checked rows out of the view. Click a row’s red × to remove just that track.

While you search, the list’s move and remove buttons act only on checked matches. **Show all** reveals any other checked tracks. Clear the search to review the whole selection before using the browser’s right-click menu.

![Track List with RefSeq and MANE selected, and two tracks available to restore](./img/tracks-menu-track-list.png)

**Restore tracks.** Tracks removed here or through the right-click menu appear in **Removed tracks**. Click **+** to add one back at the bottom, or use **Restore matches** or **Restore all** to add several with their settings. To put a group back in its original position immediately after removal, choose **Undo** once.

The removed list is temporary. Reloading the browser or switching sessions clears it. Removing a row leaves its source file intact.

## Track customization

Most changes to a track are made in its context menu, which you open by right-clicking the track.

### Selecting tracks

- **Right-click** a track to select it and open its menu. A selected track has a yellow label and a dashed border, and the menu title identifies the selection.
- Hold **Shift** and **left-click** tracks to add them to the selection, or to remove a selected track from it.
- Click the box of a metadata value next to the tracks to select all the tracks with that value (see [Metadata color boxes](#metadata-color-boxes)).
- The check box at the left end of the toolbar selects all tracks, or none.
- Press **Esc** to close the menu and clear the selection. If you close it with **×**, you can still click **Clear** at the bottom of the window.

Right-click any selected track to edit the settings the tracks have in common. **Track label** renames only the track you right-clicked.

### The track menu

To try the example, add the [phyloP 100-way signal](#add-a-single-track) twice using **Add Same**. Go to `chr7:27080000-27165000` on **hg38** and right-click the lower copy.

![Two copies of the phyloP signal with Flip vertically checked for the lower track](./img/tracks-menu-context-menu.png)

Check **Flip vertically** to turn the plot upside down. The axis follows the signal and the genomic coordinates still run in the same direction. Clear the checkbox to restore the original orientation. The setting carries over to shared views and to [**Apps → Screenshot**](apps.md#screenshot) exports in SVG, PDF and PNG. To start with a flipped track in a data hub, set [`flip`](../datahub/track_properties.md#flip) to `true`.

If a track is slow or failed to load, right-click just that track and choose **Reload track** near the bottom of the menu. The Browser retries the data request at the current region and keeps the track settings. This action is unavailable for the ruler or a selection of several tracks.

If you update files at the same URLs, finish publishing the matching set before choosing **Reload track**. The Browser bypasses its local cache for the data and coordinate index, for example `sample.bed.gz` and `sample.bed.gz.tbi`. For a searchable refBed it also clears the name index (`.names.tsv.gz`) and refreshes any open results. For a hidden annotation, use [Reload index in Find a region](../tracks/searchable-refbed.md#refresh). If a server or content delivery network still serves an old copy, refresh that copy there and try again.

Most track types share these settings.

- **Track label** changes the name in the legend. Type a name and press **Enter** or click **Set**.
- **Legend font color**: color of the track label.
- **Display mode**: how the data are drawn. Numerical tracks (bigWig, bedGraph) offer **AUTO**, **BAR** and **HEATMAP**; in AUTO mode the track is drawn as a heatmap when its height is less than 21 pixels, and as bars otherwise. Annotation tracks (genes, bed, bigBed, etc.) offer **FULL** (each item on its own row) and **DENSITY**. Interaction tracks (hic, longrange, bigInteract) offer **HEATMAP**, **ARC**, **FLATARC** and **SQUARE**.
- **Height (pixels)**: type a number and click **Set**. Annotation tracks in FULL mode have **Max rows (including overflow row)** instead.
- **Y-axis scale** (numerical tracks): **AUTO** scales the y-axis to the values in the current view. **FIXED** shows **Y-axis max** and **Y-axis min** fields, so that several tracks can share the same scale.
- **Aggregate method** (numerical tracks): how values are combined when several data points fall in one pixel: **MEAN**, **SUM**, **COUNT**, **MIN** or **MAX**.
- **Smooth (pixels)** (numerical tracks): smooth the signal over the given number of pixels.
- **Primary color**, **Secondary color**, **Background color**: click a button to open a color picker. For numerical tracks the primary color is used for positive values and the secondary color for negative values.
- **Remove track** removes the track from the view. When several tracks are selected, the button shows how many it will remove.
- **More information**: show the track's details, URL and metadata (single track only, see below).

Other items appear for specific track types, for example **Italicize text**, **Hide item less than (pixels)** and **Hide minimal items** for gene tracks, **Always draw label** for bed-like tracks, and, for Hi-C tracks, **Bin size**, **Normalization**, **Score scale**, **Max value filter**, **Min value filter**, **Data in current view (no expansion)**, **Both anchors in view window** and **Scale with height**. The options these items set can also be given in a data hub; see [track properties](../datahub/track_properties.md).

:::tip
To compare tracks side by side, select them all, then set the same **Height** and a **FIXED** y-axis scale in one go.
:::

### More information

Expand **More information** near the bottom of the menu to see the track’s **Details**, **URL** and **Metadata**, when available. Click **Copy** to copy the URL. The example includes source and alignment metadata supplied in a data hub. A bigWig added by URL alone has fewer details.

![The phyloP file URL, copy button and metadata for the 100-vertebrate alignment](./img/tracks-menu-more-info.png)

### Changing several tracks at once

Hold **Shift** and click the tracks, then right-click one of them. For example, type 80 in **Height (pixels)** and click **Set** to make both tracks 80 pixels tall.

A dash in **Flip vertically** means only some of the selected tracks are upside down. Check the box to flip them all, or clear it to return them all to the original orientation. Click **Undo** once to restore the previous mix.

![Two selected bigWig tracks with opposite orientations](./img/tracks-menu-multi-select.png)

When all selected tracks are bigWig or bedGraph tracks, the menu also has an **Apply matplot** button. It adds a new track, named "matplot wrap", that draws the selected tracks as lines in one plot. The original tracks stay in the view. Try the [two CTCF replicates](../tracks/file-tracks.md#matplot) below.

![Two CTCF replicates overlaid in a matplot below their original tracks](./img/tracks-menu-matplot.png)

### Reordering tracks

To move a track up or down:

1. Click **Reorder** (the up and down arrows) in the toolbar or press `Alt+R`.
2. Drag the track to its new position.

To rearrange many tracks, click the **Reorder many** button (list with arrow) in the toolbar. A **Reorder Tracks** panel lists all tracks; drag them into the order you want (the **Columns** slider spreads the list over several columns) and click **Apply**. See [the user interface](./browsing-ui.md) for the other toolbar tools.

### Metadata color boxes

Tracks from data hubs usually carry metadata such as sample or assay, which the Browser can show as colored boxes to the right of the tracks. Clicking a box selects every track with the same value, so you can then change them together from the right-click menu. See [Metadata](browsing-ui.md#metadata) for how to choose the columns.
