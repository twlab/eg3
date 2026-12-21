---
sidebar_position: 1
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Datahub syntax

A WashU data hub is a [JSON](https://www.json.org/) file that lists tracks and their display settings. You can [build one in the Browser](#builder), [write the JSON yourself](#write-a-hub) or [load an existing hub](#load-a-datahub).

Already have a UCSC `hub.txt`, `genomes.txt` or `trackDb.txt` file? [Connect it by URL](../use-the-browser/tracks-menu.md#connect-a-ucsc-hub-by-url) to select tracks directly. You can keep your existing files.

## Build a data hub {#builder}

Open the assembly that matches your files and choose **Tracks → Build Data Hub**. For a web hub, combine the first three sources using **Add tracks**. Start a separate hub for local files.

| Tab | How to add tracks |
| --- | --- |
| **URLs** | Paste one full HTTPS file URL per line and click **Add to hub**. Include matching index URLs on separate lines, or enter them later when editing the track. On **hg38**, choose **Try an example** to skip straight to editing. |
| **Spreadsheet** | Choose an Excel, CSV or TSV file, or paste a table with headers and click **Preview columns**. Each data row describes one web track. |
| **From view** | Check the public file tracks you want and click **Add selected**. This carries over supported display settings, Sample and Assay. Local tracks and URLs with query strings are omitted. |
| **Local files** | Select the data files and [matching indexes](../tracks/local-tracks.md#which-files-should-i-select) together. For local refBed gene search, include the matching `.names.tsv.gz` file. |

### Try the hg38 spreadsheet

Download the example table in <a href={useBaseUrl('/downloads/hub-builder/eg3-hub.xlsx')} download="eg3-hub.xlsx">Excel (.xlsx)</a>, <a href={useBaseUrl('/downloads/hub-builder/eg3-hub.csv')} download="eg3-hub.csv">CSV</a> or <a href={useBaseUrl('/downloads/hub-builder/eg3-hub.tsv')} download="eg3-hub.tsv">TSV</a> format. Each version lists the same three tracks.

1. On **hg38**, open **Tracks → Build Data Hub → Spreadsheet** and drop in the file. For workbooks with several sheets, select one under **Worksheet**.
2. Review the **Hub field** for each column. Map the data address to **File URL**. The example maps `searchIndex` to **Gene search index URL** for GENCODE v50. Use **Index URL** for a coordinate index such as `.tbi`.
3. Keep **Assay** to group tracks in the facet table. For another column such as Tissue, choose **Metadata (use header)**. Choose **Ignore** for any columns you want to leave out. Click **Add to hub**.

![Matching spreadsheet columns to hub fields for the three hg38 tracks](./img/hub-columns.png)

For your own table, use one header row and full file URLs. If you map a column to **Assembly**, its values must match the open genome. Enter the URL as cell text. A hyperlink with a display name may only give the Browser that name. Use UTF-8 for CSV or TSV. For Excel, choose an unencrypted `.xlsx` workbook. The Browser reads saved cell values and never runs formulas or macros. If a formula has no saved result, paste its values into a new sheet first.

Each hub can contain up to 5,000 tracks. Spreadsheet limits are 8 MiB per file, 100 columns and 5,000 data rows. Each workbook component, including the selected worksheet, must fit within 8 MiB when expanded. If a workbook is too large, export the track table as CSV.

### Review and save

Expand a track to check its type, label, color, height, indexes and metadata. Use the arrows to change the order. For web tracks, **On load** controls which tracks appear immediately. Fix any errors before saving.

![The hub editor with GENCODE v50 and PhyloP set to open on load and PhastCons available to add later](./img/hub-builder.png)

Choose **Preview JSON** to check what you will share. Download the draft before closing the builder. **Start over** clears the draft and keeps any tracks you already loaded. The Browser builds the hub on your device without uploading your spreadsheet or local files. Keep passwords, access tokens and private sample details out of the JSON. File contents and server access are checked when tracks load.

- **Web hub.** Click **Load hub** to try it. In the example, GENCODE v50 and PhyloP open immediately. Add PhastCons later from **Tracks → Track Facet Table → Custom**. Click **Download JSON** to save `hg38.hub.json` for [Remote Tracks](#load-a-datahub).
- **Local hub.** All tracks open together. Choose **Download JSON** and save `hub.config.json` beside the original files and indexes. The JSON stores file names and settings. To reopen the tracks, [select the folder in Add Local Hub](../tracks/local-tracks.md#view-files-or-a-folder-as-a-data-hub).

## Write a hub {#write-a-hub}

A WashU hub is a JSON array with one object per track.

``` json
[
    {
    "type": "track_type1",
    "name": "track_name1",
    "url": "track_url1",
    "showOnHubLoad": true,
    "options": {
        "color": "red"
        }
    },
    {
    "type": "track_type2",
    "name": "track_name2",
    "url": "track_url2",
    "showOnHubLoad": true,
    "options": {
        "color": "blue"
        }
    }
]
```

Each track is described by the properties listed in [Track properties](./track_properties.md). A complete
hub and an example of every track type are in [Example data hub](./example_datahub.md).

Set `"showOnHubLoad": true` on each track you want to display immediately. To try a searchable gene track, download the [GENCODE v50 hub for hg38](./example_datahub.md#example-refbed-track). It includes the [name index URL](./track_properties.md#search-index) and uses the hosted annotation files.

## Load a datahub

For remote tracks, [host the files](../tracks/file-tracks.md) where the Browser can read them. You can upload the hub JSON from your computer or host the JSON as well.

- In **Tracks** > **Remote Tracks** > **Add Data Hubs**, enter a **Remote Hub URL** and click **Load Hub**. Alternatively, drop a JSON file on **Upload Hub File**. For an uploaded hub, use full URLs for the data and indexes. Both options also accept [JSON5](https://json5.org/).
- To share a link, use the [`hub` URL parameter](../url-params.md) with a JSON or JSON5 hub, for example `https://epigenomegateway.wustl.edu/browser/?genome=mm10&hub=https://your.host/your.hub.json`. In these links, data files, coordinate indexes and gene search indexes can use paths relative to the hub file.
- For a gene page or a React application, see [loading a hub in an embed](../embedding.md#choose-tracks-and-assemblies).
- If the track files themselves are on your computer, use **Tracks** > **Local Tracks** > **Add Local Hub**. See [Local tracks](../tracks/local-tracks.md).

The tracks of the hub that are not displayed are listed in **Tracks** > **Track Facet Table**,
where they can be found by their [metadata](./track_properties.md#metadata) and added to the view.
