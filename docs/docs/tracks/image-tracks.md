---
sidebar_position: 8
---

# Image tracks

Image tracks connect genomic regions to microscopy studies. Choose `omeroidr` for thumbnails from the [Image Data Resource (IDR)](https://idr.openmicroscopy.org/) or [`omero4dn`](#4dn) to explore microscopy files from the 4D Nucleome portal.

## Load the IDR image hub (hg38)

The human hg38 genome has a public data hub with 28 image tracks from IDR studies.

1. Open hg38 and go to a gene, for example `NCAPD2`.
2. Open **Tracks** > **Public Data Hubs**.
3. Search for `IDR` under **Hubs**. The **IDR image data** hub is listed under **IMAGE COLLECTION**.
4. Click **Load** on its row.

![The IDR image data hub in Public Data Hubs](./img/image-tracks-hub.png)

The button turns into a check mark, one image track of the hub is added to the view, and a facet table of all 28 tracks of the hub appears at the top of the panel. Use the facet table to add the other image tracks (see [Tracks menu](../use-the-browser/tracks-menu.md)).

## IDR track file format {#track-file-format}

An `omeroidr` track file is a bed-like file, compressed by bgzip and indexed by tabix (see [Prepare track files](file-tracks.md#prepare-track-files)). Each line is one genomic region, usually a gene, and has 4 tab-separated columns: `chromosome`, `start`, `end`, and a JSON list of the images for that region. Each image has its IDR image ID (`imageId`) and a `details` object describing it:

```sh
chr12    6493355    6531955    [{"imageId": "5514108", "details": {"Dataset Name": "NCAPD2", "Image Name": "c0009_r0004_ana_early.companion.ome", "Characteristics [Cell Line]": "HeLa", "Assay Name": "c0009_r0004_ana_early"}}, {"imageId": "5514107", "details": {"Dataset Name": "NCAPD2", "Image Name": "c0010_r0003_ana_early.companion.ome", "Characteristics [Cell Line]": "HeLa", "Assay Name": "c0010_r0003_ana_early"}}]
```

The line above is shortened from `https://vizhub.wustl.edu/public/imagetrack/hg38/hg38-screenID-754-track.bed.gz`, the hub's track for the IDR study idr0052 (experiment C, a map of condensin proteins). The thumbnails and images are fetched from the IDR server by their image ID. In a datahub, such a track is written as:

```json
{
    "type": "omeroidr",
    "name": "idr0052-walther-condensinmap-experimentC-754",
    "url": "https://vizhub.wustl.edu/public/imagetrack/hg38/hg38-screenID-754-track.bed.gz"
}
```

## IDR options {#options}

Right-click an image track to open its menu:

- **Display mode**: **FULL** (image thumbnails) or **DENSITY**.
- **Image height**: the height of each thumbnail, in pixels.
- **Background color**.

## 4DN microscopy (hg38 and mm10) {#4dn}

The `omero4dn` track shows where microscopy files map to the genome. Each blue block represents one interval. Its label shows the number of images linked to that interval.

1. Open **hg38** at `chr1:2300000-2650000` or **mm10** at `chr11:37110000-38380000`.
2. Open **Tracks → Public Data Hubs**. Search for `4dn image data` under **Hubs** and click **Load** in the WashU results. **Tracks → 4DN** opens a separate collection of genomic tracks.
3. Click the block. For the human example, try searching for `4DNFIOKBYAQN`. Intervals with more than three images have a search box and page controls. Search covers just the selected interval.
4. Click an accession to open its [4DN file record](https://data.4dnucleome.org/files-microscopy/4DNFIOKBYAQN/) or **View image** to open [PathViewer](https://omero.hms.harvard.edu/pathviewer/viewer/untiled/478521/). Each link appears when the record has the corresponding identifier.

![Search and page through the 600 microscopy files linked to one hg38 interval](./img/4dn-details.png)

The Browser reads the index and metadata directly. Images open on the provider's site because its thumbnail service blocks embedding. In **Full** mode, SVG export includes the intervals and any labels that fit. **Density** sums the image counts of overlapping intervals.

For a custom track, use **Remote Tracks → Add Tracks → Image → omero4dn** or select the data file and index together in **Local Tracks**. The [hg38 hub](https://vizhub.wustl.edu/public/imagetrack/hg38/4dn/hg38.json) and [mm10 hub](https://vizhub.wustl.edu/public/imagetrack/mm10/4dn/mm10.json) show the hub entries. The data file uses the same indexed BED layout as IDR. Column four is a JSON array. Here is a shortened example showing a single file.

```text
chr1	2370445	2570720	[{"imageId":"478521","details":{"accession":"4DNFIOKBYAQN","experiment_type":"DNA FISH","biosource_name":"HFF-hTERT"}}]
```

Use a numeric `imageId` for PathViewer and `details.accession` for the 4DN portal. Within an interval, repeated accessions count once. The Browser can also recover a missing image ID from a legacy Harvard PathViewer link.
