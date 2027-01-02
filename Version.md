# Version history

## 65.2.0

### Keep your place across tabs

- Reload two [sessions in separate tabs](https://epgg.github.io/use-the-browser/manage-sessions#work-in-several-tabs) and each returns to its own region and tracks. If edits to the same saved session conflict, **Both views saved** lets you review the original and a local copy.
- **When upgrading**, save your work and refresh all open Browser tabs. Older versions cannot see new or edited local sessions saved by v65.2.0.

### Protect local sessions

- In **Sessions → Backup & restore**, [download selected views as a ZIP](https://epgg.github.io/use-the-browser/manage-sessions#back-up-and-restore-local-sessions). Restore them as new sessions on another computer. Keep your original data files and indexes so you can reconnect them.
- In [Storage](https://epgg.github.io/use-the-browser/manage-sessions#review-session-storage), see which session records and remembered files use the most space. If a save fails, back up the current view before refreshing. The Browser waits for your confirmation before deleting older sessions.
- Choose **Undo** within 15 seconds of deleting a local session while the page stays open.
- See [where each copy lives](https://epgg.github.io/use-the-browser/manage-sessions#where-is-my-session) and when local sessions, online sessions and downloaded files change.

## 65.1.0

### Browse with touch or a keyboard

- On a [phone or tablet](https://epgg.github.io/use-the-browser/browsing-ui#on-a-phone-or-tablet), swipe across a track to pan. Choose **Zoom** or **Highlight** to mark an interval with one finger. Use **Reorder** to move tracks and **Done** to return to **Drag**. Labels shrink in narrow views and expand again when space returns.
- [Follow a keyboard-only route](https://epgg.github.io/use-the-browser/browsing-ui#keyboard-shortcuts) from the genome picker to a gene, a transcript and an annotation track. Search results update as you type. Opening a genome from the keyboard moves focus to its coordinates.
- Direct genome links show the requested assembly loading. The picker waits until you need a custom genome form or hub reader to load that code.
- If a panel or the plot color picker fails to download, choose **Retry** to request the file again without reloading your view.

### For contributors

- Run `yarn doctor` and `yarn dev` from the repository root. [Choose a focused check](https://github.com/twlab/eg3#choose-a-quick-check) or run `yarn test:ui --list` to see all 15 Full browser test groups.

## 65.0.0

### Save and share a pangenome comparison

- In **Full**, open **hg38 → Apps → [Pangenome](https://epgg.github.io/use-the-browser/apps#pangenome)**. Switch to **Tube** and change a haplotype. [Reopen the session](https://epgg.github.io/use-the-browser/manage-sessions#save-a-pangenome-comparison) to restore the built-in graph, path order, display mode, signals and any selection for that mode alongside your tracks.
- Choose **[Share view](https://epgg.github.io/use-the-browser/apps#share-a-pangenome-view)** to send a comparison with or without your regular tracks and highlights. For one link, you can include a public graph and its index, or select up to eight eligible HPRC v2.1 signal tracks. Recipients can review or skip these sources before the browser requests them.
- Anyone with that link can read the selected URLs. Custom pangenome sources start unchecked and stay out of automatic saves, session files, online sessions and shortened links. Keep the original link to reopen those sources.

### For website developers and mirror operators

- [Embed a graph comparison](https://epgg.github.io/embedding#pangenome-viewer) in JavaScript or React with the separate [`@twlab/eg-pangenome` package](https://www.npmjs.com/package/@twlab/eg-pangenome). Use it alone or link its position to a regular browser.
- Basic opens the reference region and regular tracks. Use Full for the graph. Mirrors offering online sessions should [update both session handlers](https://github.com/twlab/eg3/blob/v65.0.0/backend/README.md#upgrading-for-pangenome-sessions) to preserve comparisons. Local session files and full links work without a backend.

## 64.12.0

### Compare haplotypes in the Pangenome viewer

- In **Full**, open **hg38 → Apps → [Pangenome](https://epgg.github.io/use-the-browser/apps#pangenome) → Open at MICB**. Compare the two HG00438 haplotypes on the HPRC release 2 graph. Drag to pan and scroll to zoom in Linear, Tube or Variants. The reference tracks follow the graph.
- Choose **Examples → [PTPRN2 · AluYb8](https://epgg.github.io/use-the-browser/apps#compare-cpgs-across-an-alu-insertion)** to compare the same CpG at two different donor coordinates. Pin the site and use **Share view** to reopen it in another browser. Export paired measurements as TSV or [save a figure](https://epgg.github.io/use-the-browser/apps#export-a-pangenome-figure) as SVG or PNG.
- Explore a [MICB insertion](https://epgg.github.io/use-the-browser/apps#check-insertion-boundaries) in **Walks**. Count the paths through the graph, compare methylation in a heatmap and move the insertion boundary to see which CpGs enter or leave. **Export boundary CpGs** records the selected placement.
- Open a local or HTTPS GBZ-base graph with its matching path index. On HPRC v2.1, add [BigWig signals and BED or BigBed intervals](https://epgg.github.io/use-the-browser/apps#supported-pangenome-files) in donor coordinates. Graph data load on demand.
- Start with the [seven narrated videos](https://www.youtube.com/playlist?list=PLURp6cXW8gkc) or [download the offline tutorial](https://github.com/twlab/eg-pangenome-demo/releases/tag/v1.0.0).

## 64.11.0

### Calculate signal tracks and compare regions

- In **Apps → [Track Calculations](https://epgg.github.io/use-the-browser/apps#track-calculations)**, combine bigWig or bedGraph signals in the current view or a saved region set. Calculate a difference, ratio, log₂ fold change, replicate mean, z-score or smoothed signal. Add the result as a local track or download it as bedGraph. The result keeps the coordinates you calculated.
- New Gene Plot and Scatter Plot analyses default to **[Covered bases](https://epgg.github.io/use-the-browser/apps#choose-how-to-average-signal)**. Each base with data counts equally, including measured zeros. Gaps are excluded. Hover to check coverage. Older saved analyses keep their original averaging method.
- In **Apps → Gene Plot**, [compare up to four heatmaps](https://epgg.github.io/use-the-browser/apps#compare-and-cluster-heatmaps) with aligned rows and synchronized zoom. Sort or cluster regions by the first track and save a cluster as a new region set.
- In **Apps → Scatter Plot**, [select points with a box or lasso](https://epgg.github.io/use-the-browser/apps#create-a-set-from-selected-points) and choose **Create region set** to inspect those intervals in the Browser.

## 64.10.0

### Find public data, compare regions and save a figure record

- Use **Tracks → [Search Public Data](https://epgg.github.io/use-the-browser/tracks-menu#search-public-data)** to find WashU and UCSC hubs, tracks in hubs you have opened, and ENCODE and 4DN files. Try `heart` on hg38. If one source fails, retry it while browsing the other results.
- In **Apps → [Region Set View](https://epgg.github.io/use-the-browser/apps#region-set-view)**, paste BED rows, coordinates, gene symbols or transcript IDs. Check strand and flanks before saving. Older sets with a missing strand need the affected rows added again from their original source.
- Follow each region’s display direction in the navigator. Zoom in to reveal crowded labels, jump to the exact copy you highlighted and exit to restore your previous view. Signal smoothing stops at region boundaries.
- In **Apps → [Screenshot](https://epgg.github.io/use-the-browser/apps#save-a-figure-record)**, choose **Include figure record** to save an SVG, PDF or PNG with its assembly, ordered intervals, selected tracks and display settings in a ZIP. File URLs are optional and off by default. Review coordinates, labels and metadata before sharing.

## 64.9.0

### Reopen and share a custom genome

- Under **Add custom genome → [FASTA or sizes](https://epgg.github.io/use-the-browser/pick-genome#fasta-genes)**, open a FASTA with a GTF or GFF3. To restore the files in this session after a refresh, select **Keep DNA and genes after refresh**. This is off by default. If the FASTA is too large for the 256 MiB session limit, you can keep just the gene track and its indexes. Manage copies under **Tracks → Remember Local Files**.
- The [reconnect prompt](https://epgg.github.io/tracks/local-tracks#reopen-files-after-a-refresh) now sits in the center of the visible track. For a disconnected searchable refBed, select the original GTF or GFF3 to rebuild the track in place, or choose the data file and both indexes together.
- Use **Share → [Save project ZIP](https://epgg.github.io/use-the-browser/share-settings-help#share-a-custom-genome)** to send a colleague the assembly, connected searchable gene tracks and optional DNA. A regular view link leaves out local files and requires the same assembly on the other device.
- Use **Share → [Export for web hosting](https://epgg.github.io/genomehub#export-from-browser)** to prepare a GenomeHub for your own HTTPS site or S3. After uploading the extracted files, send the **Copy Browser link** URL. Readers can [review the sources and open the assembly](https://epgg.github.io/genomehub#open-hosted-assembly) directly.

## 64.8.0

### Explore yeast and fruit fly genes

- On **Choose a genome → [Try a project](https://epgg.github.io/use-the-browser/pick-genome#try-a-project)**, select **Budding yeast · GAL1** for the full yeast genome or **Fruit fly chr4 · ey** for chromosome 4 only. The Browser downloads just the selected project. Review its DNA and searchable gene track, then choose **Open project**.
- Follow the [walkthrough](https://epgg.github.io/use-the-browser/real-genomes) to measure the 668-base gap between GAL10 and GAL1 or find the extra 180-base exon in a fly transcript. Download the project ZIP to reopen it offline or rebuild it from FASTA and GTF.

### Load gene tracks and embed the Browser

- Each track shows a small spinner or an error message in the center of its visible plot. When region details are available, click the spinner to see which intervals are loading.
- For refBed in **Tracks → Remote Tracks**, **Use default** fills in the expected gene search index URL. The file must already exist. Follow [Build a name index](https://epgg.github.io/tracks/searchable-refbed#existing) to create one or clear the field for display only.
- Searchable remote refBed tracks now match chromosome names such as `1` and `chr1` when the assembly and annotation use different spellings.
- The [Terms of Use](https://github.com/twlab/eg3/blob/main/LICENSE.txt) link opens in a new tab. The Browser hides its footer inside an [iframe](https://epgg.github.io/embedding#html-iframe).
- The separately released [`@twlab/eg` 64.2.0](https://epgg.github.io/embedding#custom-genomes-in-a-panel) lets JavaScript and React panels open a hosted GenomeHub assembly or a local project ZIP.

## 64.7.0

### Keep working after a refresh

- In **Tracks → [Remember Local Files](https://epgg.github.io/use-the-browser/pick-genome#remember-local-files)**, choose which local tracks, indexes and reference DNA to reopen in this session. Save copies up to 256 MiB in total per session or link the original files in supported browsers. Copies and permissions stay on this device, in the same browser profile and site.
- If a file is unavailable, use **Reconnect** when offered or **[Choose files](https://epgg.github.io/tracks/local-tracks#reopen-files-after-a-refresh)** in its original track row. The row keeps its position, label and display settings.
- Local text tracks use [PapaParse 5.7.1](https://github.com/advisories/GHSA-2m3w-6mh6-8j3w) to address slow parsing of certain quoted fields.

### Update and share custom genomes

- In **Add custom genome → [Manage genomes](https://epgg.github.io/use-the-browser/pick-genome#manage-genomes)**, edit the display name, opening region and hosted refBed tracks. New sessions use the updated defaults. Existing sessions keep their views.
- Use **Tracks → [Build Gene Track](https://epgg.github.io/tracks/searchable-refbed#replace-local)** to replace a local gene track and both indexes from a new GTF or GFF3. Keep the row’s appearance and use **Undo** to compare with the previous version. Remember the replacement again to keep it after a refresh.
- In **Tracks → Save Genome Project → [GenomeHub](https://epgg.github.io/genomehub#export-from-browser)**, download a ZIP for static hosting with one custom assembly and selected searchable gene tracks. Include DNA only if you want readers to access it. You choose where to publish the files.
- Follow the [worked example](https://epgg.github.io/use-the-browser/custom-genome-example) to compare the same 75 bases and two isoforms using GTF, GFF3 and a saved project.

## 64.6.0

### Open a reference and search its genes

- In **Add custom genome → [FASTA or sizes](https://epgg.github.io/use-the-browser/pick-genome#fasta-genes)**, drop a local FASTA and a GTF or GFF3 together. Search by gene symbol, gene ID or transcript ID and compare isoforms. Try **Example FASTA + genes → Start at DEMO1 → Save and open** in Full or Basic.
- For a plain local FASTA, the Browser [builds an index on your device](https://epgg.github.io/use-the-browser/pick-genome#auto-fasta) in the background. You can cancel the scan or download the `.fai` to skip it next time. For BGZF, select the compressed FASTA, `.fai` and `.gzi` together. Once indexed, even a multi-gigabyte reference can be read in small sections.
- Connect an [indexed FASTA on HTTPS or S3](https://epgg.github.io/use-the-browser/pick-genome#remote-fasta) to a new assembly or use **Apps → [Fetch Sequence](https://epgg.github.io/use-the-browser/apps#local-reference-for-a-custom-genome)** on an existing one. Choose **Remember this public FASTA** to reconnect after a refresh and include public links in genome JSON. Temporary links stay out of exported files.

### Take DNA and searchable genes to another computer

- In **Tracks → [Save Genome Project](https://epgg.github.io/use-the-browser/pick-genome#genome-project)**, check **Include local FASTA in the ZIP** to bundle the entire reference, including its headers and indexes. This option is off by default. The combined project limit is 256 MiB. For larger references, save the gene tracks and reconnect the FASTA separately.
- **Add custom genome → Open project** restores bundled DNA and genes for the session without a reference server. Keep the ZIP to reopen them after a refresh. Projects with DNA use ZIP format version 2 and require Browser v64.6.0 or later. Leaving DNA out preserves compatibility with v64.5.0.

## 64.5.0

### Browse your own assembly

- In **Add custom genome**, [build an assembly](https://epgg.github.io/use-the-browser/pick-genome#build-from-chromosome-sizes-or-a-fasta-index) from a chromosome sizes file or FASTA index (`.fai`). Choose an opening interval and save the assembly on your device.
- **Tracks → [Build Gene Track](https://epgg.github.io/tracks/searchable-refbed#builder)** converts GTF or GFF3 into refBed, a coordinate index and a name index in your browser. Search by gene symbol, gene ID or transcript ID, compare isoforms and jump to a transcript.
- **Tracks → [Save Genome Project](https://epgg.github.io/use-the-browser/pick-genome#genome-project)** packages a custom assembly and selected searchable local gene tracks in one ZIP. Use **Add custom genome → Open project** on another computer or after a refresh. Keep the ZIP to restore local files. It contains chromosome sizes and annotations but omits the underlying DNA sequence.

### Build hubs and share results

- When you add an alignment from Annotation Tracks, both [Remote Tracks and Local Tracks](https://epgg.github.io/use-the-browser/comparative-browsing#show-tracks-of-the-query-genome) now offer the aligned assembly. For example, after adding the hg38 to mm10 comparison, you can load a mouse signal on mm10.
- Create a WashU hub from [an Excel, CSV or TSV table](https://epgg.github.io/datahub#builder), pasted URLs, tracks in the current view or local files. Review the tracks and metadata before downloading the hub JSON.
- [Save a Gene Plot or Scatter Plot analysis](https://epgg.github.io/use-the-browser/apps#save-and-reopen-an-analysis) with its values, intervals, settings and selections. Reopen the JSON without fetching the original tracks, or download a ZIP with the analysis, figures and tables.
- [Screenshot](https://epgg.github.io/use-the-browser/apps#include-metadata-in-a-figure) includes visible metadata columns and an optional color key in SVG, PDF and PNG. Metadata controls, session panels and track popups share a consistent layout. Cytoband labels and ruler ticks have separate space.

## 64.4.0

### Explore tracks and analyze signals

- Open a local [VCF](docs/docs/tracks/file-tracks.md#vcf) with its Tabix index to inspect variants and sample genotypes. Local files load directly from your computer again.
- Opening a new hub link on the same genome skips loading tracks from the previous view. Reloading the same link still preserves your edits.
- Click a RepeatMasker, BED or bigBed feature to see its coordinates and available details in a consistent layout.
- [Gene Plot](docs/docs/use-the-browser/apps.md#gene-plot) and [Scatter Plot](docs/docs/use-the-browser/apps.md#scatter-plot) now use D3 instead of Plotly. Export Gene Plot as SVG or use box or lasso selection in Scatter Plot and download a PNG.

### Start with less JavaScript

- Full and Basic load navigation panels and the Hi-C and VCF readers when needed. Opening the genome picker or a standard hg38 view downloads less code.
- Both editions include only the Lodash functions they use. [Screenshot](docs/docs/use-the-browser/apps.md#screenshot) retains vector PDF output and embedded images while omitting unused HTML conversion tools.
- The [release guide](docs/browser-release.md) covers verification, backups and recovery for the official sites. Mirrors can keep their existing settings and use the [updated checklist](https://github.com/twlab/eg3/blob/v64.12.0/docs/release-64.md).

## 64.3.0

### Manage large track collections

- Open **Tracks → [Track List](docs/docs/use-the-browser/tracks-menu.md#track-list)** and search by label, type, hub, genome, accession or metadata. Try `heart ATAC` to match both words across fields. **Select matches** lets you move or remove a group without acting on checked rows outside the filter.
- Recover removed tracks with their settings at the bottom of the list, or use **Undo** immediately to restore their original positions. The removed list clears when you reload or switch sessions.
- Panning a loaded view with many tracks requires less work. Labels and selection borders move together using native scrolling, loading animations stop once data arrive, and reordering unchanged tracks reuses loaded data. See the [reproducible panning test](scripts/check-many-tracks.mjs).

### Prepare figures

- In **Apps → [Screenshot](docs/docs/use-the-browser/apps.md#screenshot)**, choose static tracks directly or use the browser selection, including rows below the viewport. Add a title, adjust label size and width, and choose a background. **Retake Screenshot** refreshes the snapshot while keeping the styling.
- Download editable SVG, a single-page vector PDF or PNG at 1× to 4×. SVG and PDF can retain clipped content beyond the displayed interval. Choose PNG if the file should contain only the visible pixels.

### Reopen tracks from the 2022 Browser

- [`rgbpeak`](docs/docs/tracks/file-tracks.md#rgbpeak) shows scored bigBed peaks with height from the BED score and color from `itemRgb`.
- [Alignment segments](https://epgg.github.io/tracks/file-tracks#segments) support `pairwise` and its alias `snv`, plus `snv2` for files with separate detail columns. The service-backed `snp` track is unchanged.
- On hg38 or mm10, search **Tracks → Public Data Hubs** for `4dn image data`. Click an [`omero4dn` interval](https://epgg.github.io/tracks/image-tracks#4dn) to browse linked microscopy files and open a record or image. **Tracks → 4DN** remains the separate genomic track collection.
- Full and Basic support these tracks. For Cooler data, [convert the original `.cool` or `.mcool` file to `.hic`](https://epgg.github.io/tracks/file-tracks#hic). A HiGlass tileset ID alone is insufficient.

### Run a mirror or embed a viewer

- Mirror operators can check the installed release and edition in [`version.json`](docs/docs/installation.md#build-and-deploy). The `version` field remains the build ID used by open tabs.
- The separately released [`@twlab/eg` 64.1.0](https://www.npmjs.com/package/@twlab/eg/v/64.1.0) adds [Basic JavaScript and React imports](docs/docs/embedding.md#basic-javascript-viewer). The full React Browser bundles its collection reader so a Vite host can open ENCODE and 4DN without copying a worker into its public directory.

## 64.2.0

### Connect genome, 3D and microscopy views

- [Float, dock or maximize the 3D viewer](docs/docs/tracks/3d.md#arrange-linked-views) while keeping your camera angle and labels. Choose **Show in 3D** in a gene popup to mark a transcript. To jump back to the genome, click a structure segment and choose **Browser region**.
- Use **Figure 1 layout** to compare the genome, structure and microscopy image together. Try the [HOXA1 example on hg19](docs/docs/tracks/3d.md#compare-a-locus-with-microscopy).

### Animate tracks and share a movie

- Select compatible signals, BED tracks or interactions and [create a dynamic track](docs/docs/tracks/dynamic-tracks.md#create-a-dynamic-track-from-selected-rows) from the right-click menu. The legend, plot and hover card use the same frame colors.
- In **Apps → [Export Movie](docs/docs/use-the-browser/apps.md#export-movie)**, preview a dynamic track and download a looping GIF or an MP4 where AVC encoding is available. Choose the playback speed and whether to include labels. Export runs locally.

### Explore interactions

- Right-click a HiC, longrange or bigInteract track for [Circlet and Chord views](docs/docs/tracks/interaction-views.md). Inspect individual links or compare chromosome pairs, filter by score and save the diagram as SVG. Regional views reuse loaded data. The coarse, unnormalized Hi-C overview loads on request.
- Fixed missing bigInteract records when an integer value appeared alongside a text label, including GTEx eQTLs.

### Choose a mirror or embed

- The Full mirror loads 3D, animation and interaction views when you open them. The smaller [Basic mirror](docs/docs/installation.md#basic-builds) includes Circlet and Chord and omits 3D, dynamic tracks and movie export. If a session contains a track that needs Full, Basic keeps its definition.
- For a gene or variant page, the [Basic JavaScript viewer](docs/docs/embedding.md#basic-javascript-viewer) uses the same `createBrowser` API as the standard JavaScript viewer. Run `yarn package:basic` to build both Basic ZIPs.

### Find public tracks

- Search [Public Data Hubs](docs/docs/use-the-browser/tracks-menu.md#public-data-hubs) across WashU and UCSC. Open a hub to include its tracks in **Loaded tracks**. The [Track Facet Table](docs/docs/use-the-browser/tracks-menu.md#track-facet-table) now applies the first search reliably. Try a file accession or a combination like `hg38 H3K27ac liver`.
- Browse [UCSC Hubs](docs/docs/use-the-browser/tracks-menu.md#ucsc-hubs) by assembly or paste a UCSC hub URL. Expand a group, inspect the metadata and select the tracks to display.
- Search [ENCODE and 4DN](docs/docs/use-the-browser/tracks-menu.md#encode-and-4dn) separately under **Tracks**. On hg38, try `K562 H3K27ac` in ENCODE ChIP signals or `WTC-11 cardiac` in 4DN.

### Work with genes and coordinates

- Choose a searchable refBed or indexed bigGenePred track when [creating a region set](docs/docs/use-the-browser/apps.md#create-a-set) or [labeling a 3D model](docs/docs/tracks/3d.md#label-genes-and-regions). **Reference genes** remains available where configured. You can also enter coordinates alone.
- The [toolbar](docs/docs/use-the-browser/browsing-ui.md#tool-bar) keeps its familiar order on narrow screens. Hiding the toolbar or navigator preserves the region. Ruler labels adapt to the available width on screen and in SVG exports.
- For long chromosomes, supply a remote refBed track's `.csi` URL in **Index URL**. The [refBed tools](docs/docs/tracks/searchable-refbed.md) validate transcripts, build both coordinate and name indexes, and optionally limit gene suggestions to the assembly's configured chromosomes.

The [WashU genome catalog](https://github.com/twlab/eg3-genomes) updates separately from the Browser. Available collections and default annotations depend on the catalog your site uses.

## 64.1.0

### Faster startup

- The genome picker loads the track viewer when you open an assembly. In [local Chrome tests](https://github.com/twlab/eg3/pull/193), the picker requested 77% less JavaScript than v64.0.0. Direct hg38 links requested 55% less. These figures measure uncompressed JavaScript, excluding track data.
- Follow a link to another assembly in the same tab without downloading the previous genome again. If the new assembly is slow to open, choose **Keep previous session** to return to your view.
- Static mirrors can serve all 67 built-in assemblies from [`assets/genomes/`](docs/docs/installation.md). The Browser loads each definition as needed. If the configured catalog cannot supply a compatible built-in assembly, the Browser uses the local copy.

### Embed the Browser

- Install [`@twlab/eg` 64.0.0](https://www.npmjs.com/package/@twlab/eg/v/64.0.0) with `npm install @twlab/eg`. Choose the standalone JavaScript viewer, a React gene panel or the full React Browser. The package has its own version.
- Try the [gene explorer examples](https://github.com/twlab/embed-eg3) or follow the [embedding guide](docs/docs/embedding.md) to add a viewer to your site or migrate from `wuepgg`.

## 64.0.0

### Explore more genomes

- Choose [Explore UCSC GenArk](docs/docs/use-the-browser/pick-genome.md#explore-genark) in the genome picker. Search by common name, scientific name or accession, then filter by group. Try `giant panda`. The directory loads only when needed. Curated site assemblies keep their existing defaults.
- Search **Collections** for `HG00438` to try [HPRC Pangenome](docs/docs/use-the-browser/pick-genome.md#hprc). The WashU catalog pairs 464 assemblies across 232 Release 2 samples. **Hap 1** and **Hap 2** open individual UCSC assemblies in their own coordinates.
- Choose **Compare epigenomes** to align both haplotypes to hg38 or CHM13 v2.0. Start from the same reference to keep your current single-region position. Select available CAT2 genes, methylation, Kinnex expression, Fiber-seq or reference Hi-C from the [HPRC Epigenome Portal](https://epigenome.humanpangenome.org/?tab=sample).

### Search and work with tracks

- [Dock a panel](docs/docs/use-the-browser/browsing-ui.md#work-with-panels) on the right or keep a floating panel open while browsing. The analytics choice now sits below the browser. Local sessions have a visible **Rename** button.
- Use [SNP search](docs/docs/use-the-browser/browsing-ui.md#snp-search) on hg19 or hg38. Try `rs7412` to see the locations for the active assembly. The field stays hidden on genomes without configured SNP search. Gene popups show transcript structure, strand and coordinates together.
- Panning, zooming and reopening a saved view preserve the intended coordinates. BigWig bars and SVG axes use the visible data range. A fixed scale in one group no longer affects other groups.
- Custom cytobands support the assembly's own sequence names. Local indexed tracks accept either file selection order. Same-site track paths resolve correctly in workers. Hi-C bin selection handles files with resolutions in different orders.

### For mirrors and developers

- [Enable GenArk and HPRC](docs/docs/genomehub.md#genark-directory) in the catalog and [configure SNP search](docs/docs/genomehub.md#snp-search) per genome. These features work on static mirrors.
- The [embedding guide](docs/docs/embedding.md) covers iframe, JavaScript and React examples, data hubs and resizing. For the subsequent npm release, see [Embed the Browser](#embed-the-browser).

## 63.0.0

- Restored the classic layout with clearer track menus and a smaller footer. Right-click a track to flip it vertically or reload its data and indexes. SVG exports preserve the flip.
- Tracks load directly from their hosts. If a request fails, use **Retry** or follow the **CORS setup** link on the track.
- Search [indexed refBed tracks](docs/docs/tracks/searchable-refbed.md) by gene symbol or ID, compare isoforms and jump to a transcript. Try GENCODE v50 on hg38. The **Reference genes** tab keeps the original search available.
- Browse multiple [GenomeHubs](docs/docs/genomehub.md) and open GenArk assemblies by accession. Sites can update genomes without rebuilding the Browser. EG3 displays UCSC bigGenePred tracks directly and supports gene search when compatible indexes are available.
- Static mirrors still work without a backend. Sites can enable [online sessions](docs/docs/use-the-browser/manage-sessions.md) with editable 90-day guest links and email sign-in for private sessions. Owners can issue and revoke view or edit links. Existing Firebase sites can keep old bundles readable while users save new copies to AWS.
- Saved views keep their original locus if the site later changes the assembly's opening region. If a site assembly is unavailable, the Browser offers a retry and keeps same-named custom genomes separate.
- With [Go Live](docs/docs/use-the-browser/share-settings-help.md#go-live) enabled, guests and signed-in presenters can share selected tracks for up to four hours. Signed-in hosts can approve other signed-in users to edit tracks in **Collaboration**.
- Sites can enable TinyURL with a server-side token. **Share** creates a QR code from the shortened view link.

## 62.0.0

-

## 61.9.5

## 61.9.1

## 61.9.0

## 61.2.0

- fixed geneplot and scatterplot fetch error
- fixed sesssion load from home screen, when sessionId is invalid
- added more workers, delete delay of startTransition

## 61.1.1

- fixed home screen session load, bundleId is checked first before loading session so user can choose

## 61.1.0

- fixed bug where pdf screenshot doesn't show tracklegend
- reverted hic fetch changes and fixed 403 error bug

## 61.0.92

- pdf screenshots are now editable

## 61.0.6

- fixed hic fetch error

## 61.0.5

- reworked fetch function, queue individual track, and return when finish
- fixed bug with initial load when there are more than one group
- change local cache for data

## 61.0.3

- fixed bigbed, bed, bedcolor configOptions
- fixed g3d tracks, sizing
- fixed g3d adding regionset
- fixed meta term values
- fixed methlc legend height bug
- added download pdf to screenshot

## 61.0.0

- added new feature, collections
- reworked custom genome
- custom and default genome can be added to create a new collection
- fixed highlight flicker when updating region data
- schema rework for custom genome, and session
- added chrom alias check to fetching
- screenshot postioning fix, for genomealign and its highlight
- added bigbedColor track
- added new default collection to home
- refactor default genomes

## 60.0.8

- fixed genomealign x windowView positioning after loading for fine and rough mode
- fixed highlight position for fine mode and to account for gaps.
- fixed vcf fetching too much data
- added visual for contents that are too small
- session now default to home screen when tab is closed, previous can still be loaded
- fixed genomealign parsing when remote session
- reworked aggregate for viewWindow grouping. group will adjust on new group track add and doesn't recalculate every worker finish
- home css adjustment to look in sizing

## 60.0.6

- refactor full svg, trackmanager init
- fix bed featuredetail,
- fixed matplot for bedgraph
- display only negative range when data has negative data on auto for numerical tracks
- position for name of genes shows in viewWindow

## 60.0.5

- added select/deselect all tracks checkbox
- fixed categorical track clicking on feature cause a crash

## 60.0.4

- fixed categorical track config height
- fixed ruler window view position in screenshot and svg download
- fixed screenshot not displaying when there's a track with error

## 60.0.3

- fixed grouping
- fixed sessions upload for genomealign
- refactor trackmanager global config
- refactor aggregation code
- fixed grouping
- allow redux state persist for package version

## 60.0.1

- fixed longrange and hic
- fixed parse strand bug for + and -
- UI sizing adjustment for new resizeable/positional tabs
- reworked ui for regionset, geneplot, scatterplot
- reworked ui for all hubs tabs
- added darkmode to new tabs

## 60.0.0

- reduced memory usage and increase fps
- improve performance when graphic acceleration is turned off
- new tab UI for navbar and tools, allow resizing and changing position
- new designed for navbar, toolbar, and home
- reworked home sesssion ui
- fixed region parsing issue, for regionset, sessionfiles, and remote session
- added back regionset divider
- session works with regionset
- sessions backward compatible with eg2
- implement check for negative only, positive only , or both display for numerical tracks
  to adjust track display
- tool structure rework, behaves like eg2

## 59.4.1

- when zoomed in, while in modbed summary mode, rect now has same width as base instead of one pixel line

## 59.4.0

- fixed bug where you can't add tracks when there are no tracks
- added genome

## 59.3.1

- Added summary and detail displayMode to modbed

## 59.3.0

- Allow consuming app, to obtain session data when used as a package

## 59.2.5

- improved initial load
- fixed bug causing slow down when viewing vcf tracks
- added export function, for users using package to obtain information about the trackstate

## 59.2.4

- fixed performance issue when dragging track due to translateX
- fixed performance issue when updating pointer position on track

## 59.2.3

- added height and width property to package, user can change the size of container holding tracks

## 59.2.2

- fixed config menu position in package
- fixed bin and normalize options for hic track

## 59.2.1

- recreated ReactModal and removed dependency on package
- recreated trackfacet and table
- fixed zIndex issue in package version where modal components behind other components
- fixed trackConfig positioning issue in package

## 59.1.1

- fixed vcf not updating when changing zooming and viewRegion
- fixed screenshot causing crash when dragging track after opening and closing screenshot menu
- fixed dbedgraph not displaying
- fixed css for some track during screenshot view
- change browser back to save state after refresh
- refactor tracklegend
- mute some redux error

## 59.1.0

- added config options to change tracklegend font color
- fixed toolbar issue where click might not work
- added more conditions to prevent tracks from redrawing
- fixed height issue with categorical tracks
- fixed vcf zoom causing crash
- query genome follows genomealign in rough mode
- outsideclicks now unselects and close config menu
- added query genome Annotation tracks selection when user add genomealign
- fixed crash when user move tracks when screenshot is open
- unselect Drag in toolbar will stop the track from moving
- fixed bigwig, numerical track not displaying the right density, because of computation
- reorganzing workers, and refactor code by moving them into one centralize location
- bugs fixs with, highlight menu, hubs
- implement old genome align rough hover css

## 59.0.0

- fixed rough mode genome alignment
- fixed sparse numerical display, now showing full view
- fixed feature placer, now correctly converting from genomic loci to xspan
- added better error checking for fetch
- rechecked all tracks for bugs with changes to feature placer
- readjusted color config for genomealign rough mode
- optimized and refactor trackmanager

## 58.0.5

- fixed critical bug where genome that querys with genomealign fetches too much data, increasing performance
- implemented white space checking for searching genome coordinates
- fixed long range text track not parsing file correctly
- fixed genome align rough mode color config

## 58.0.2

- fixed groupscale not displaying because of new code rework

## 58.0.1

- fixed small issue with custom genome not properly displaying when given id and name property

## 58.0.0

- reduced memory usage by combining loops and removing repeating creation of array elements
- implement workers into package version and refactor worker creation
- fixed configmenu css positioning
- fixed heatmap beam position
- fixed url link bug when you can't make a url after clicking url link
- implement full url for users that can't use tinyurl
- fixed genome align for package
- fixed clear all history bug and refactor history state
- clear static numerical fetch instance raw data after fetch, reducing memory usage
- implement persist state for package version, each new component keeps their previous state and load it on refresh
- changed how numerical track are displayed when there are only negative or positive

## 57.0.1

- added more error checking for saving sessions
- removed unused session tab
- small changes to session picker css, clearer import and move icon to top

## 57.0.0

- Implemented a way for users to retry fetching a track if there is an error
- Implemented History menu, allow user to change to past or future states
- Implemented URL param for datahub
- Implemented shortcut keys for tools
- implemented auto detect if file is ensembl and displays them
- Allow users to import session in Genome picker menu
- Pressing Escape now allow users to exit out of sub menus
- Redesign Sessions, history, toolbar and genome picker
- refactor gene search
- Reworked toolbar to fit screen when user zoom in and out
- fixed memory deleting memory caching
- fixed issues between sessions
- fixed issues with custom genome saving them in session
- increase overall stability and increase error checks

## 56.0.8

- fixed the css issue of tool bar

## 56.0.7

- fixed search bar css
- fixed screenshot bug where track crashes
- fixed bug when tabs open changing state cause crash
- fixed bug when changing state to the latest do not update tracks

## 56.0.6

- fixed bug where track not showing when the user scroll to previous regions
- updated bigwig fetch, @gmod/bbi to new version, fixed error with negative regions

## 56.0.5

- implemented longrange local text tracks
- increase track draw speed, by using less useeffect
- fixed error when user select IMAGECOUNT

## 56.0.4

- center toolbar
- fixed initial slow loading by separating out flexlayout (found by wenjin)
- increase reactivity when switching between pages
- refactor state, userViewRegion, sizeChange, and viewRegion

## 56.0.3

- Fixed modbed crash when zooming in
- implement ability for user to save chromosomes to app session for remotely loading custom genomes
- moved Toolbar above tracks
- fixed local upload bug, where changing configs will crash
- implemented a more in depth parse for regionset and multi chromosome regions
- refactor viewRegion and userViewRegion to only use genomeCoordinate

## 56.0.2

- Fixed app session, not loading previous after saving
- implement ability for user to save chromosomes to app session for remotely loading custom genomes

## 56.0.1

- Fixed the screenshot bug
- Fixed initial loading position

## 56.0.0

- implement multiple workers to fetch and process data, individual
  tracks group will be immediately display without waiting for all tracks
  to be finishes processing
- track now support touch screen devices, allowing the user to move the tracks with touch controls
- implement hover data for ruler
- improved speed of loading tracks
- fixed tooltip hover for metadata
- fixed aggregateMethod config bug
- fixed flexlayout height bug
- implement indicator that shows number of items too small
- refactor packages.json
- refactor checking const objects

## 55.2.0

- added g3d UI and flexlayout component
- remote track, indicator when a user submit a track
- moved workers to genomeroot, decreasing init load times
- fixed where configmenu appears, so it doesn't get cut off
- refactor states in trackmanager
- fixed bug where groupscale are not applying in screenshot

## 55.1.0

- Added loading indicator and track placeholder
- Added fetch seq in the top menu tab
- Implement apply matplot in right click menu
- Implement bin and norm for hic track
- Fixed track fetching the same regions when scrolling too fast or slow internet
- Fixed session upload where tracks is updated before genomeconfig
- Fixed regionSet bug
- refactor fetchworker

## 55.0.3

- Reworked screenshots - using expanded view only and working with genomealign and interaction
- Fixed highlight issue in screenshot, causing it to crash
- Fixed highlight on tracks when resizing window
- Stop the screenshot page from going blank from clicking download svg

## 55.0.2

- Refactor package.json
- Reorganize files for modularization
- Updated npm version

## 55.0.1

- Fixed a bug in screenshot
- Fixed a session saving error

## 55.0.0

- This is the first version of the third generation of the WashU Epigenome Browser, code was rewritten based on Vite.js and React framework, this update is described at [the Browser 2025 NAR update paper](https://doi.org/10.1093/nar/gkaf387).
