---
slug: /
sidebar_position: 1
---

import dnaProject from './use-the-browser/img/demo-genes.eg3.zip';
import exampleProject from './use-the-browser/img/example.eg3.zip';

# Introduction

![eg logo](/img/home/eg.png)

*Gateway to the epigenome. (Art by **Ting Wang**)*

The **WashU Epigenome Browser** is a web-based genome browser for exploring genomic and epigenomic data. It runs entirely in your web browser: track files are read directly from where they are hosted (or from your own computer), and only the part of each file needed for the region on screen is fetched.

This documentation describes the current generation of the Browser, available since 2025 at [https://epigenomegateway.wustl.edu/browser/](https://epigenomegateway.wustl.edu/browser/).

## What's new in v65.2

**Move your views to another computer.** Open **Sessions → Backup & restore**, select the views you want and choose **Download ZIP**. On the other computer, choose **Load a session → Restore ZIP**. [Keep the original files and indexes](use-the-browser/manage-sessions.md#back-up-and-restore-local-sessions) so you can reconnect local tracks.

- [Work in two tabs](use-the-browser/manage-sessions.md#work-in-several-tabs) and reload each at its own position. Choose **Review sessions** if the Browser saves a second copy after conflicting edits.
- [Review storage](use-the-browser/manage-sessions.md#review-session-storage) before freeing space. If you delete the wrong local session, choose **Undo** within 15 seconds while the page is open.

### Highlights from v65.1 {#whats-new-in-v651}

**Try a gene search without a mouse.** In **Search for a genome**, type `hg38`, press **Tab** to reach the result and press **Enter**. Press **Enter** again on the coordinates and type `TP53`. Use the arrow keys to choose a gene and **Enter** to see its transcripts. [Continue to an annotation track](use-the-browser/browsing-ui.md#keyboard-shortcuts).

- **On a phone or tablet**, [swipe across the tracks](use-the-browser/browsing-ui.md#on-a-phone-or-tablet) to pan. Choose **Zoom** to select a region with one finger. Tap **Done** to return to **Drag**.
- **After an interrupted download**, use **Retry** in the panel or **Retry color picker** in your plot to continue in the same view.

### Highlights from v65.0 {#whats-new-in-v65}

**Reopen a graph alongside your tracks.** In Full, choose **hg38 → Apps → [Pangenome](use-the-browser/apps.md#pangenome) → Open at MICB**. Select **Tube**, change the second haplotype and reload the tab. Your [saved comparison](use-the-browser/manage-sessions.md#save-a-pangenome-comparison) keeps both haplotypes in order.

- **Send a colleague the same view.** Choose [Share view](use-the-browser/apps.md#share-a-pangenome-view) to include your regular tracks and highlights. You decide which extra public graph or signal URLs to include in each link. Anyone with the link can read those URLs. The recipient can review them before loading the data.
- **Add a graph to your website.** Try the [standalone JavaScript and React viewer](embedding.md#pangenome-viewer) with the included offline example.

### Highlights from v64.12

**Follow both copies of a human genome.** In the Full browser, open **hg38 → Apps → [Pangenome](use-the-browser/apps.md#pangenome) → Open at MICB**. Drag the graph or scroll to zoom. The main browser follows the same region.

- **Compare one CpG.** In the [PTPRN2 example](use-the-browser/apps.md#compare-cpgs-across-an-alu-insertion), pin a CpG to see its position and methylation on both paths. Use **Share view** to send a colleague the same comparison.
- **Inspect an insertion.** At [MICB](use-the-browser/apps.md#check-insertion-boundaries), move the boundary by eight bases. Which two CpGs enter the interval and which two leave?
- **Learn by example.** Watch the [seven short videos](https://www.youtube.com/playlist?list=PLURp6cXW8gkc) or [download the tutorial](https://github.com/twlab/eg-pangenome-demo/releases/tag/v1.0.0) for offline use.

### Highlights from v64.11

**Compare signals across 12 human promoters.** Open hg38 and try the [two-track heatmap example](use-the-browser/apps.md#compare-and-cluster-heatmaps) in **Apps → Gene Plot**. Cluster the rows by H3K4me3 and see how H3K27ac varies across the same promoters. Save one cluster as a new region set or [select points in Scatter Plot](use-the-browser/apps.md#create-a-set-from-selected-points).

- **Calculate a new track.** Follow the [mouse *Pvalb* example](use-the-browser/apps.md#compare-two-signals-at-pvalb) to compare ATAC-seq signals in **Apps → Track Calculations**. Add the result to the view or download a bedGraph.
- **Check what went into a mean.** New Gene Plot and Scatter Plot analyses average over [covered bases](use-the-browser/apps.md#choose-how-to-average-signal). Measured zeros count and missing bases are excluded. Older saved analyses keep their original method.

### Highlights from v64.10

**Find a dataset and compare it across regions.** On hg38, choose **Tracks → [Search Public Data](use-the-browser/tracks-menu.md#search-public-data)** and try `heart`. Browse WashU and UCSC hubs alongside ENCODE and 4DN files. Open a hub to search the tracks inside it.

- **Compare promoters.** Try the [12 human promoters](use-the-browser/apps.md#region-set-view). Check the direction of each window, zoom in on a region and use **Exit** to return to your previous view.
- **Record a figure.** In **Apps → Screenshot**, select [Include figure record](use-the-browser/apps.md#save-a-figure-record) to download the image with its coordinates and track settings. Review the record before sharing it, even if you leave out file URLs.

### Highlights from v64.9

**Bring your own genome and share it with a colleague.** Open a [FASTA with a GTF or GFF3](use-the-browser/pick-genome.md#fasta-genes). To return to the same session after a refresh, select **Keep DNA and genes after refresh**. This optional copy stays in your browser profile on this device.

- **Recover a gene track.** Click [Choose files](tracks/local-tracks.md#reopen-files-after-a-refresh) in the disconnected row and select the original annotation to rebuild its indexes.
- **Send the files directly.** Use **Share → [Save project ZIP](use-the-browser/share-settings-help.md#share-a-custom-genome)**. Include DNA if your colleague needs to read the sequence offline.
- **Publish a link.** Use **Share → [Export for web hosting](genomehub.md#export-from-browser)**, upload the extracted files to your site and send the [Browser link](genomehub.md#open-hosted-assembly) so readers can review and open the assembly.

### Highlights from v64.8

**Explore a genome without preparing any files.** Go to **Choose a genome → [Try a project](use-the-browser/pick-genome.md#try-a-project)**. Select the complete budding yeast genome or fruit fly chromosome 4, then choose **Open project**. Each includes DNA and searchable genes.

- Follow the [yeast and fly walkthrough](use-the-browser/real-genomes.md) to measure the gap between GAL10 and GAL1 or compare four transcripts of the fly gene *ey*.
- Adding your own [remote refBed](tracks/searchable-refbed.md#remote)? The **Build a name index** link in **Remote Tracks** shows how to prepare the file for gene search.

### Highlights from v64.7

**Pick up where you left off.** Before refreshing, choose **Tracks → [Remember Local Files](use-the-browser/pick-genome.md#remember-local-files)** to save selected tracks and reference DNA for this session on your device. If a file becomes unavailable, use **Reconnect** or **[Choose files](tracks/local-tracks.md#reopen-files-after-a-refresh)** in its track row to keep your settings.

- **Update an assembly.** In **Add custom genome → [Manage genomes](use-the-browser/pick-genome.md#manage-genomes)**, change its name, opening region or hosted gene annotations for new sessions. For local annotations, [replace a gene track](tracks/searchable-refbed.md#replace-local) from a new GTF or GFF3.
- **Publish a custom genome.** Use **Tracks → Save Genome Project → [GenomeHub](genomehub.md#export-from-browser)** to prepare files for S3 or another HTTPS site. Review the selected gene tracks and optional DNA before you upload them.
- **Try the [downloadable example](use-the-browser/custom-genome-example.md).** Find the exon that one transcript skips, then check the same result from a saved project.

### Highlights from v64.6

**Try a genome with DNA and searchable genes.** <a href={dnaProject} download="demo-genes.eg3.zip">Download the demo project</a>. In Full or Basic, choose **Add custom genome → Open project**, select the ZIP and click **Open project**. At `ctgA:11-85`, use **Apps → [Fetch Sequence](use-the-browser/apps.md#fetch-sequence) → Fetch** to read 75 bases. Click the coordinates and search for `DEMO1` to compare its two isoforms.

- **Open your own files.** Drop a [FASTA and its GTF or GFF3](use-the-browser/pick-genome.md#fasta-genes) together. The Browser can [index a plain FASTA](use-the-browser/pick-genome.md#auto-fasta) in the background on your device. Download the `.fai` to skip the scan next time.
- **Connect a hosted reference.** Use an [indexed HTTPS or S3 FASTA](use-the-browser/pick-genome.md#remote-fasta). Only choose **Remember this public FASTA** if anyone can read the links.
- **Take a small reference offline.** In **Tracks → [Save Genome Project](use-the-browser/pick-genome.md#genome-project)**, check **Include local FASTA in the ZIP**. Anyone with the ZIP can read the full sequence and headers. For projects over 256 MiB, keep the FASTA separate.

### Highlights from v64.5

**Try a custom genome.** <a href={exampleProject} download="example.eg3.zip">Download the example project</a>. Choose **Add custom genome → Open project** and select the intact ZIP. Click the coordinates, choose **Curated genes** and search for `DEMO1` to compare its two isoforms. You can do this in Full or Basic without signing in.

- **Use your own data.** Start with [chromosome sizes or a FASTA index](use-the-browser/pick-genome.md#build-from-chromosome-sizes-or-a-fasta-index), then [build a searchable gene track](tracks/searchable-refbed.md#builder) from a GTF or GFF3 file. Keep a copy with [Tracks → Save Genome Project](use-the-browser/pick-genome.md#genome-project) to reopen the files after a refresh or on another device.
- **Build a hub.** [Import a spreadsheet](datahub/datahub.md#builder), match its columns to track settings and metadata, then download the hub JSON.
- **Share your results.** [Reopen a saved analysis](use-the-browser/apps.md#save-and-reopen-an-analysis) in Gene Plot or Scatter Plot. [Include metadata and a color key](use-the-browser/apps.md#include-metadata-in-a-figure) when exporting a browser figure.

### Highlights from v64.4

- **Open a local variant file.** Load a compressed [VCF](tracks/file-tracks.md#vcf) and its Tabix index from your computer. Click a variant to inspect its genotypes.
- **Compare signals.** In [Gene Plot](use-the-browser/apps.md#gene-plot), export a plot as SVG. In [Scatter Plot](use-the-browser/apps.md#scatter-plot), draw a box or lasso around points of interest and save the view as PNG. Both apps now use D3.
- **Start browsing with less to download.** The Browser waits until you need a panel or a Hi-C or VCF reader before loading its code.

### Highlights from v64.3

- **Organize a large view.** In [Track List](use-the-browser/tracks-menu.md#track-list), filter by several terms, select matching rows and move them together. Restore removed tracks with their settings before you leave the session. Panning and reordering loaded tracks now take less work.
- **Make a figure.** In [Apps → Screenshot](use-the-browser/apps.md#screenshot), reuse your selected tracks, set a title and label width, then save an SVG, PDF or high-resolution PNG.
- **Reopen older tracks.** Try the [scored peak](tracks/file-tracks.md#rgbpeak) and [alignment segment](tracks/file-tracks.md#segments) examples on hg38. To explore [4DN microscopy](tracks/image-tracks.md#4dn), search Public Data Hubs for `4dn image data` on hg38 or mm10.

### Highlights from v64.2

- [Compare a gene in three views](tracks/3d.md#compare-a-locus-with-microscopy). Try **HOXA1** on hg19, choose **Show in 3D** in its gene popup and open its microscopy thumbnail. **Figure 1 layout** puts both views beside the genome.
- Search [WashU and UCSC hubs](use-the-browser/tracks-menu.md#public-data-hubs) by name or description, then search the tracks in the hubs you open. For [ENCODE and 4DN](use-the-browser/tracks-menu.md#encode-and-4dn), use their own entries under **Tracks**.
- Choose a searchable gene track when [building a region set](use-the-browser/apps.md#create-a-set) or [labeling a 3D structure](tracks/3d.md#label-genes-and-regions). Available annotations and public collections depend on your site's genome catalog.

### Earlier in v64

- In **v64.1**, the genome picker loads the track viewer and assembly details when you open a genome. A direct link to a region loads just the selected assembly.
- In the genome picker, [explore UCSC GenArk](use-the-browser/pick-genome.md#explore-genark) or search for `HG00438` to [compare both HPRC haplotypes](use-the-browser/pick-genome.md#hprc) on hg38 or CHM13. These choices depend on the site's catalog.
- On a wide screen, [dock a panel](use-the-browser/browsing-ui.md#work-with-panels) beside the tracks. Try [SNP search](use-the-browser/browsing-ui.md#snp-search) with `rs7412` on hg19 or hg38.
- To add the Browser to another site, try the [iframe, JavaScript and React examples](embedding.md). The JavaScript and React examples use [`@twlab/eg` on npm](https://www.npmjs.com/package/@twlab/eg).

## Basic usage

1. **Pick a genome.** Choose one of the built-in genome assemblies, or add your own. See [Pick a genome](use-the-browser/pick-genome.md).
2. **Move around.** Search for a gene, a SNP or a region, then pan and zoom. See [User interface](use-the-browser/browsing-ui.md).
3. **Add annotation and public data tracks.** Try [Search Public Data](use-the-browser/tracks-menu.md#search-public-data) with `heart` on hg38 to find WashU and UCSC hubs alongside ENCODE and 4DN files. See [Add and customize tracks](use-the-browser/tracks-menu.md) for individual collections.
4. **Add your own data.** Show files hosted on a web server by their URL, or files on your own computer. See [Track file formats](tracks/file-tracks.md), [Local tracks](tracks/local-tracks.md) and [Datahub](datahub/datahub.md).
5. **Analyze and share.** Use the [Apps](use-the-browser/apps.md) for region sets, gene plots, screenshots and more, or share a [link](url-params.md). The Browser saves your work locally. You can also [save online or download a session file](use-the-browser/manage-sessions.md#where-is-my-session). For a custom genome with local gene tracks, share the [project ZIP](use-the-browser/pick-genome.md#genome-project) so the recipient gets the files too.

## Where to find what

| I want to… | Read |
| --- | --- |
| learn the interface | [Use the Browser](use-the-browser/pick-genome.md) |
| know which file formats are supported and how to prepare them | [Tracks](tracks/file-tracks.md) |
| search my own GTF or GFF3 by gene symbol or transcript ID | [Build Gene Track](tracks/searchable-refbed.md#builder) |
| describe many tracks in one file | [Build Data Hub](datahub/datahub.md#builder) |
| share a plot with its values and settings | [Analysis downloads](use-the-browser/apps.md#save-and-reopen-an-analysis) |
| build a link that opens the Browser on my data | [URL parameters](url-params.md) |
| compare genomes | [Comparative browsing](use-the-browser/comparative-browsing.md) |
| view 3D genome structure | [3D structure](tracks/3d.md) |
| embed a gene panel or the full browser | [Embed the Browser](embedding.md) |
| run my own copy | [Run your own copy](installation.md) |
| add a genome or a track type to the code | [Developer guide](developer/add-genome.md) |

## History

### current generation since 2025

* [Access the Browser](https://epigenomegateway.wustl.edu/browser/)
* [AWS mirror](https://epigenomegateway.org/browser/)
* [Source code](https://github.com/twlab/eg3)
* [Documentation](https://epgg.github.io/)

### the 2nd generation since 2018

* [Access the Browser](https://epigenomegateway.wustl.edu/browser2022/)
* [AWS mirror](https://epigenomegateway.org/browser2022/)
* [Source code](https://github.com/lidaof/eg-react)
* [Documentation](https://eg.readthedocs.io/en/latest/)

### the 1st generation since 2010 (retired)

* The 1st generation browser is no longer online. Links made for it (`/legacy/?genome=...&datahub=...`) open in the current browser, which converts the datahub on the fly, see [legacy links](url-params.md#legacy-links-datahub-coordinate).
* [Source code](https://github.com/epgg/eg)
* [Documentation](https://wiki.wubrowse.org/)

## Questions or feedback?

* Please submit an [issue request](https://github.com/twlab/eg3/issues). We will try to get back to you as soon as possible.
* Talk to us on our [Discord server](https://discord.gg/2PHxAEJFf7).
* More ways to reach us, and how to cite the Browser, are on the [Contact us](contact.md) page.
