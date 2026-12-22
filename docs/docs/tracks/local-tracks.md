---
sidebar_position: 4
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Local tracks

Use **Tracks → Local Tracks** to view files on your computer. Your web browser reads the files locally without uploading them to a server. Use [Add Local Track](#view-local-files-as-tracks) to open one file type at a time, or [Add Local Hub](#view-files-or-a-folder-as-a-data-hub) to open several types together with saved labels and colors.

<a href={useBaseUrl('/downloads/local/eg3-local-tracks.zip')} download="eg3-local-tracks.zip">Download the local tracks example (ZIP)</a> and extract it into a folder. Leave the `.gz` file compressed. Open **hg38** and go to `chr17:7660000-7690000`. The example contains two simulated signals for practice. Signal B is included in two formats so you can compare the results.

## View local files as tracks

1. Open **Tracks → Local Tracks → Add Local Track**.
2. In **Track type**, choose **bigWig**. Under **Track file**, click **Choose files or drop them here** and select `Signal-A.bigWig` and `Signal-B.bigWig` together. You can also drag both files onto the box.
3. Check that **Assembly** is **hg38**. When comparing genomes, choose the assembly that matches the files.
4. Optionally enter `{"color": "#1565a8", "height": 64}` in **Options** to draw both tracks in blue. The [JSON options](../datahub/track_properties.md) apply to every file in the selection.
5. Click **Add Track**. When **Track added successfully** appears, the two tracks are at the bottom of the view, labeled with their file names.
6. Change **Track type** to **bedGraph**. Select `Signal-B.bedGraph.gz` and its index `Signal-B.bedGraph.gz.tbi` together. Replace **Options** with `{"color": "#187665", "height": 64}` for green, then click **Add Track** again.

![Add Local Track with the bedGraph and its matching Tabix index selected for hg38](./img/local-tracks-form.png)

Close the panel. The bottom two rows show the same peaks because both files contain Signal B.

![Two blue bigWig rows and a green bedGraph row showing the same peaks as the second bigWig](./img/local-tracks-added.png)

### Which files should I select?

Local tracks use the same [file formats](./file-tracks.md) as remote tracks. For plain text files without an index, use [Local Text Tracks](./text-tracks.md).

| Select | Track types | Files to open together |
| --- | --- | --- |
| Track files only | bigWig, bigBed, [rgbpeak](./file-tracks.md#rgbpeak), bigGenePred, HiC, bigInteract, dynseq, G3D (Full browser) | One or more files of the chosen type. Each file becomes one track. |
| Track and Tabix index | bedGraph, methylC, modbed, categorical, bed, [pairwise, snv, snv2](./file-tracks.md#segments), [omero4dn](./image-tracks.md#4dn), vcf, refBed, longrange, [longrangecolor](./file-tracks.md#longrangecolor), qBED | A bgzip-compressed file and its matching `.tbi` index, such as `sample.bedGraph.gz` and `sample.bedGraph.gz.tbi`. |
| BAM and its index | BAM | A BAM file and its matching `.bai` file, such as `sample.bam` and `sample.bam.bai`. |

If you see **Please select both track and index files**, check that the index name includes the full data file name and select both files in one step.

For **VCF**, select the compressed file and its index together, for example `sample.vcf.gz` and `sample.vcf.gz.tbi`. Zoom in and click a variant to see the sample genotypes if the file contains them.

For **bigGenePred**, select a single `.bb` file to display transcripts. Gene search requires a [remote bigGenePred track with Trix files](./file-tracks.md#biggenepred).

For **refBed**, select `genes.refbed.gz` and `genes.refbed.gz.tbi` to display transcripts. Include `genes.refbed.gz.names.tsv.gz` in the same selection to search by symbol or ID. If you have GTF or GFF3, [build all three files in the Browser](./searchable-refbed.md#builder). If only the hub JSON is on your computer, use [Upload Hub File](./searchable-refbed.md#hub) with full HTTPS addresses for the remote files.

## View files or a folder as a data hub

The example ZIP includes a local hub that opens all three tracks at once. If you already added the tracks individually, remove those rows first to avoid duplicates.

1. In **Tracks → Local Tracks**, switch to **Add Local Hub**.
2. Click **Choose folder** and select the extracted folder. Alternatively, click **Choose multiple files** or drop all five files together on that box. Include `hub.config.json` and the `.tbi` index.
3. The tracks open immediately. Close the panel when it shows **3 tracks added**.

![Add Local Hub showing the two ways to select files and confirmation that three tracks were added](./img/local-tracks-hub-form.png)

The hub gives each row its own label and color. The orange and green tracks both show Signal B.

![Local data hub showing Signal A in blue, Signal B in orange and Signal B bedGraph in green](./img/local-tracks-hub-added.png)

### Make your own local hub

To create `hub.config.json` in the Browser, choose **Tracks → Local Tracks → Add Local Hub → Build a local hub**. Select the data files and indexes together, check the track labels and click **Download JSON**. See [Build a data hub](../datahub/datahub.md#builder) for the editing options.

Keep the data files, indexes and a file named `hub.config.json` together in one folder. The example folder contains these five files.

```text
hub.config.json
Signal-A.bigWig
Signal-B.bigWig
Signal-B.bedGraph.gz
Signal-B.bedGraph.gz.tbi
```

List the tracks in display order in `hub.config.json`. The example uses these settings.

```json
[
  {
    "filename": "Signal-A.bigWig",
    "type": "bigwig",
    "name": "Signal A",
    "options": { "color": "#1565a8", "height": 64 }
  },
  {
    "filename": "Signal-B.bigWig",
    "type": "bigwig",
    "name": "Signal B",
    "options": { "color": "#b94d25", "height": 64 }
  },
  {
    "filename": "Signal-B.bedGraph.gz",
    "type": "bedgraph",
    "name": "Signal B bedGraph",
    "options": { "color": "#187665", "height": 64 }
  }
]
```

- Set `filename` to the exact file name and `type` to the track type. Files missing from the folder or the list are skipped.
- Use `name`, `label`, `options` and `metadata` as in a [remote data hub](../datahub/datahub.md). See [track properties](../datahub/track_properties.md).
- Keep each index beside its data file using the naming rules [above](#which-files-should-i-select). Omit index files from the JSON list.

If the panel asks for `hub.config.json`, check the file name and include it in your selection. If **No tracks matched** appears, compare the `filename` entries with the file names in the selected folder.

## Reopen files after a refresh

On a custom genome, you can [save the assembly and its searchable refBed tracks in a genome project](../use-the-browser/pick-genome.md#genome-project) before refreshing. Reopen the ZIP from **Add custom genome → Open project** to restore the tracks and gene search.

To reopen selected tracks automatically, use **Tracks → [Remember Local Files](../use-the-browser/pick-genome.md#remember-local-files)** before refreshing. If your browser asks for read access again, click **Reconnect** in the track row.

If a row says **Local file disconnected**, click **Choose files** in the center of that row. The label, position and display settings stay in place. Check that the files belong to the correct sample and assembly.

- For Signal A, select the bigWig. For the bedGraph row, select the compressed data and its matching `.tbi` together.
- For a searchable refBed, select the compressed track, `.tbi` and `.names.tsv.gz` together. You can also choose the original GTF or GFF3 alone to rebuild the track and both indexes on this device. If warnings appear, review them before clicking **Use track**.

Choosing replacement files clears an old saved selection for that row. Use **Remember Local Files** again to save the replacement. A [local hub](#view-files-or-a-folder-as-a-data-hub) can open several tracks together in a new view.

![Choose files in the original signal rows after a refresh](./img/local-tracks-after-reload.png)

To include the tracks in an online session or share them with others, host the files on a web server and add them as [Remote Tracks](../use-the-browser/tracks-menu.md#remote-tracks).

## See also

- [Local text tracks](./text-tracks.md) for plain-text bed, bedGraph and interaction files without compression or indexing.
