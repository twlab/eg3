---
sidebar_position: 3
---

# Track properties

## type

*Required*. `type` specifies the track type. The track types the Browser can display are:

| kind | types |
| --- | --- |
| annotation | `bed`, `bedcolor`, `bigbed`, `bigbedcolor`, `biggenepred`, `refbed`, `hammock`, `geneAnnotation`, `categorical`, `repeatmasker`, `rmskv2`, `jaspar`, `snp`, `vcf` |
| peak | [`rgbpeak`](../tracks/file-tracks.md#rgbpeak) |
| numerical | `bigWig`, `bedGraph`, `qBED`, `boxplot`, `dynseq`, `matplot` |
| methylation | `methylC`, `modbed` |
| interaction | `hic`, `longrange`, `longrangecolor`, `bigInteract` |
| alignment | `bam`, `genomealign`, [`pairwise`, `snv`, `snv2`](../tracks/file-tracks.md#segments) |
| dynamic | `dynamic`, `dynamicbed`, `dbedgraph`, `dynamichic`, `dynamiclongrange` |
| image | `omeroidr`, [`omero4dn`](../tracks/image-tracks.md#4dn) |
| other | `ruler`, `g3d` |

The file format behind each type is described in [Track file formats](../tracks/file-tracks.md).
A `g3d` track is shown in a 3D viewer panel rather than as a track row. A track whose type is not
in this list is not displayed.

:::info note

`type` is case insensitive.
:::

## name

*Required*. `name` specifies the track name used internally by the browser. It is also displayed as the track legend if no [label](#label) is specified. Value can be any string.

## label

*Optional*. `label` specifies the track legend displayed in the browser. It overrides the [name](#name) attribute. Value can be any string. The label can also be changed later with **Track label** in the menu that opens when you right-click a track.

## flip

*Optional*. Set `"flip": true` on a track to display its plot upside down. The default is `false`. The Browser keeps the genomic coordinates and data values unchanged. You can toggle [Flip vertically](../use-the-browser/tracks-menu.md#the-track-menu) in the right-click menu. The [Screenshot preview](../use-the-browser/apps.md#screenshot) and SVG, PDF and PNG downloads use the same orientation.

```json
{
  "type": "bigwig",
  "name": "phyloP 100-way",
  "url": "https://vizhub.wustl.edu/public/hg38/conservation/hg38.phyloP100way.bw",
  "showOnHubLoad": true,
  "flip": true
}
```

## url

*Required*. `url` contains the URL to the track file and needs to be HTTP or HTTPS location string.

:::danger important

A `url` is required for all the tracks read from a file. Gene annotation tracks, like `refGene`, do not need a `url`, as they are served by the Browser for each genome. The `ruler` track does not need a `url` either.
:::

:::caution caution

Each user-provided `url` must link to a publicly available website, without password protection, so that the browser can read in the file.
:::

:::info note

`url` can use a path relative to the datahub URL. Say you have a file `a.bigWig` next to your datahub `http://your.host/your.hub.json`: the `url` of its track can be either `http://your.host/a.bigWig` or just `a.bigWig`. Relative paths work when the hub is loaded by its URL from **Tracks** > **Remote Tracks** > **Add Data Hubs**. For `refbed` and `biggenepred` tracks, relative paths also work with the [`hub` URL parameter](../url-params.md). Use full URLs for other track types with this parameter and for all tracks in hubs uploaded as files.
:::

## indexUrl

*Optional*. For a tabix-indexed file (such as `bed`, `bedGraph`, `refbed`, `methylC` or `categorical`), the Browser reads the index from the file URL followed by `.tbi`. Set `indexUrl` if the address differs. For refBed, always set `indexUrl` for a [CSI index](../tracks/searchable-refbed.md#long-contigs), even beside the data file. Put the name index in [`options.searchIndex`](#search-index).

## showOnHubLoad

*Optional*. If specified to `true`, the track will be displayed when hub is loaded. Default value: `false`.

## metadata

*Optional*. An object specifying the metadata of the track. Metadata are shown as colored boxes next
to the tracks (choose the terms to show with **Metadata** in the toolbar above the tracks) and are
used to sort and filter tracks in **Tracks** > **Track Facet Table**.

In this basic example the value of each metadata term is a **string**:

```json
    "metadata": {
        "sample": "bone",
        "assay": "MRE"
    }
```

To choose the color of a term's box yourself, give the value as an object with a `name` and a
`color` (any CSS color, such as `"red"` or `"#FF0000"`):

```json
    "metadata": {
        "sample": { "name": "bone", "color": "#FF0000" }
    }
```

This example from the public Roadmap data hub has more complex metadata definitions and makes use of a **list of strings** to build a *hierarchical structure*:

```json
    {
        "url": "https://egg.wustl.edu/d/hg19/GSM997242_1.bigWig",
        "metadata": {
            "Sample": [
                "Adult Cells/Tissues",
                "Blood",
                "Other blood cells",
                "CD4+_CD25-_Th_Primary_Cells"
            ],
            "Donor": [
                "Donor Identifier",
                "Donor_332"
            ],
            "Assay": [
                "Epigenetic Mark",
                "Histone Mark",
                "H3",
                "H3K9",
                "H3K9me3"
            ],
            "Institution": [
                "Broad Institute"
            ]
        },
        "type": "bigwig",
        "options": {
            "color": "rgb(159,0,72)"
        },
        "name": "H3K9me3 of CD4+_CD25-_Th_Primary_Cells"
    }
```

The list of metadata is ordered from more generic to more specific and
helps build the facet table hierarchy making the **search** and
**filter** functions in track table easier.

The metadata term `genome` has a special meaning: it names the genome a track belongs to when that
genome is not the one being viewed, and the track is then displayed through a genome alignment
track. See [Comparative browsing](../use-the-browser/comparative-browsing.md).

## details

*Optional*. Use `details` for notes about the track. Expand **More information** in the [track menu](../use-the-browser/tracks-menu.md#more-information) to see these notes alongside the URL and metadata.

```json
{
  "details": {
    "Data source": "UCSC",
    "Description": "Conservation scores across 100 vertebrates"
  }
}
```

![More information with track details, URL and metadata](./img/track-properties-more-information.png)

## queryEndpoint

*Optional*. Most of the time this parameter is used with a geneAnnotation track. When users deal with a custom genome, or a genome not listed in the NCBI or Ensembl databases, the gene search link would not work. In such a case, you can specify a custom database to query detailed information. For example, for some trypanosome genomes, genes should be queried through TriTrypDB, so the track can be defined like this:

```js
    {
        type: "geneAnnotation",
        name: "gene",
        label: "TriTrypDB genes",
        genome: "TbruceiLister427",
        queryEndpoint: { name: "TriTrypDB", endpoint: "https://tritrypdb.org/tritrypdb/app/search?q=" },
    }
```

## querygenome

*Required for `genomealign` tracks*. The name of the other genome of the alignment, for example
`"querygenome": "mm10"`. See the [genomealign example](./example_datahub.md#example-genomealign-track).

## options

*Optional*. All track render options are placed in an object called `options`. Most of them can also
be changed after the track is displayed, in the menu that opens when you right-click the track. This
object can have the following properties:

### searchIndex {#search-index}

*Optional for remote `refbed` tracks*. Set `options.searchIndex` to the URL of the [name index](../tracks/searchable-refbed.md) built from the same refBed file. Omit it for display only. The Browser never guesses the name index URL. The separate [`indexUrl`](#indexurl) at the top level points to the Tabix coordinate index and defaults to `url` followed by `.tbi`.

A displayed track with a name index gets a [Gene search](../use-the-browser/browsing-ui.md#gene-search) tab for the active genome. Tracks with identical data, Tabix and name index URLs share one tab, even if their labels differ. The [GENCODE v50 hub](./example_datahub.md#example-refbed-track) shares its tab with the hg38 catalog.

For a hub loaded by URL, all three paths resolve relative to the hub JSON. This example puts all three files together in a `v1` subdirectory. If you use **Upload Hub File**, supply full URLs for each file.

```json
[
  {
    "type": "refbed",
    "name": "My genes v1",
    "url": "v1/genes.refbed.gz",
    "indexUrl": "v1/genes.refbed.gz.tbi",
    "options": {
      "searchIndex": "v1/genes.refbed.gz.names.tsv.gz"
    },
    "showOnHubLoad": true
  }
]
```

### searchTrix and searchTrixIndex {#search-trix}

*Optional for remote `biggenepred` tracks.* Set `options.searchTrix` to the matching `.ix` URL to enable [gene search](../tracks/file-tracks.md#biggenepred). The `.bb` file must have an extra index on `name`. Omit both options for display only.

A plain `genes.ix` URL implies `genes.ixx` in the same folder. Set `options.searchTrixIndex` to the full `.ixx` URL if the `.ix` address has a query string, a fragment or a different suffix, or if the two files have different paths. For a hub loaded by URL, relative paths resolve against the hub JSON. For **Upload Hub File**, use full URLs as in the [tiger example](./example_datahub.md#biggenepred-tiger).

### color

`color` is used to define the color for each track. A color name, RGB values, or hex color code can be used. For more about color name or RGB please see [https://www.w3schools.com/css/css_colors.asp](https://www.w3schools.com/css/css_colors.asp).

### color2

`color2` is used to define the color for negative values from the track data. In annotation tracks
(such as `bed`, `bigbed` and gene annotation tracks), `color` is used for items on the forward
strand and `color2` for items on the reverse strand.

### backgroundColor

`backgroundColor` defines the background color of the track.

### legendFontColor

`legendFontColor` defines the color of the track legend text.

### height

`height` controls the height of the track which is specified as a number and displayed in *pixels*.
For [`rgbpeak`](./example_datahub.md#rgbpeak), it sets the plot height in both `full` and `density` modes.
For annotation tracks it applies in `density` [display mode](#displaymode); in `full` mode the
height follows the number of rows, see [maxRows](#maxrows).

### ensemblStyle

For a file whose chromosomes are named `1`, `2`, `3`… (Ensembl style) instead of `chr1`, `chr2`,
`chr3`…, set `ensemblStyle` to `true`. When the option is not set, the Browser detects the naming
from the file. In the right-click menu this is **Ensembl Style**.

### yScale

To compare [rgbpeak](../tracks/file-tracks.md#rgbpeak) tracks using the same BED score range, set `"options": { "yScale": "fixed", "yMin": 0, "yMax": 1000 }`. Auto scaling uses the visible peaks.

`yScale` allows you to configure the track's y-scale. Options include *auto* or *fixed*. *auto* sets the y-scale from 0 to the max value of values in the view region for a given track. *fixed* means you can specify the *minimal* and *maximal* value.

### yMax

`yMax` is used to define the *maximum* value of a track's y-axis. Value is number.

### yMin

`yMin` is used to define the *minimum* value of a track's y-axis. Value is number.

:::danger important

If you need the track to be in *fixed* scale, you need to specify `yScale` to *fixed* besides setting `yMax` and `yMin`.
:::

```json
    "options": { "yScale": "fixed", "yMax": 0.5, "yMin": 0 }
```

The same bigWig file with `auto` and with a `fixed` scale from 0 to 0.5; values above `yMax` are
drawn in the [colorAboveMax](#colorabovemax) color:

![A bigWig track with an auto and with a fixed y-scale](./img/track-properties-yscale.png)

### colorAboveMax

`colorAboveMax` defines the color displayed when a *fixed* [yScale](#yscale) is used and a value exceeds the [yMax](#ymax) defined. Default: `red`.

### color2BelowMin

`color2BelowMin` defines the color displayed when a *fixed* [yScale](#yscale) is used and a value is below the [yMin](#ymin) defined. Default: `darkgreen`.

### group

Give bigWig or bedGraph tracks the same positive `group` number to share a Y axis. In auto mode the browser uses the visible values across those tracks. A negative value outside the visible region no longer moves the zero line.

Add this `options` object to each track in the group.

```json
{ "options": { "color": "red", "group": 1 } }
```

For a fixed range, set the same bounds on each member. Other groups keep their own scales.

```json
{ "options": { "group": 1, "yScale": "fixed", "yMin": 0, "yMax": 32 } }
```

The two top tracks below have independent maxima of 13 and 32. The bottom two show the same files in group 1 and share the range 0–32.

![Two bigWig tracks with their own y-scales, and the same tracks in one group](./img/track-properties-group.png)

### displayMode

`displayMode` specifies display mode for each tracks. Different tracks have different display modes as listed below.

| type | display mode |
| --- | --- |
| bigWig, bedGraph | *auto* (default), *bar*, *heatmap* |
| bed, bigBed, rgbpeak, bigGenePred, refBed, geneAnnotation, repeatmasker, pairwise, snv, snv2, omero4dn | *full* (default), *density* |
| hic, longrange, longrangecolor, bigInteract | *heatmap* (default), *arc*, *flatarc*, *square* |

In *auto* mode a numerical track is drawn as bars, or as a heatmap when the track is very short.
In *density* mode an annotation track shows the number of items along the genome as a bar chart.

A `genomealign` track has no display mode option: it switches by itself between the *rough* view
(when zoomed out) and the *fine* view, which shows the aligned bases, when you zoom in to less than
about 10 bases per pixel. See [Comparative browsing](../use-the-browser/comparative-browsing.md).

The four display modes of an interaction track, here the same Hi-C file:

`heatmap`

![A Hi-C track in heatmap mode](./img/track-properties-hic-heatmap.png)

`flatarc`: like `arc` mode, but the curves are flatter (they are cubic curves).

![A Hi-C track in flatarc mode](./img/track-properties-hic-flatarc.png)

`square`: a JuiceBox-like view of a Hi-C map.

![A Hi-C track in square mode](./img/track-properties-hic-square.png)

### aggregateMethod

At high zoom-out level when 1 on-screen pixel spans >1bp, the underlying track data needs to be summarized into a single value for browser display. `aggregateMethod` is used to control how the data is summarized. Supported values include: `MEAN`, `SUM`, `COUNT`, `MAX`, `MIN`. Default value is `MEAN`.

### smooth

`smooth` option allows you to smooth the graph of a quantitative track using window mean values. The browser will use the mean values from region \[current_position - smooth, current_position + smooth\]. Default value is 0 (no smooth applied).

### maxRows

`maxRows` controls the number of rows of an annotation track in `full` mode, like a geneAnnotation
track. Items that do not fit are counted in a "… items hidden" line. Default: 20.

### rowHeight

For `categorical` tracks, the height of the track row in pixels. Default: 20.

### hiddenPixels

For annotation tracks, when an element spans less than `hiddenPixels` on the screen, this item will not be displayed. Default value is 0.5 pixel. Set to 0 will display all elements.

### alwaysDrawLabel

For `bed` and `bigbed` tracks. The label of an item is normally drawn only when there is enough
space inside the item block; with `alwaysDrawLabel` set to `true`, the label is always drawn, next to
the block when it does not fit inside.

![A bed track without and with alwaysDrawLabel](./img/track-properties-always-draw-label.png)

### italicizeText

For gene annotation tracks, `true` writes the gene names in italics.

### categoryColors

For `refbed` and gene annotation tracks, the colors of the gene categories, see the
[refbed example](./example_datahub.md#example-refbed-track).

### isCombineStrands

For methylC tracks, `isCombineStrands` will specify if the strands should be combined `true` or not combined `false`. We recommend combining strands for viewing CpG methylation, but leaving strand information for non-CpG methylation.

### depthFilter

For methylC tracks a `depthFilter` can be set to filter out any bases with less than the depth (coverage) specified.

### depthColor

For methylC tracks specify a `depthColor` for the depth line that overlays the bars.

### maxMethyl

For methylC tracks specify the y-axis max (for both strands) using `maxMethyl`. Options range from (0-1\].

### colorsForContext

For methylC tracks, the bar and background colors of each methylation context, see the
[methylC example](./example_datahub.md#example-methylc-track).

### Options for interaction tracks

These options apply to `hic`, `longrange`, `longrangecolor` and `bigInteract` tracks. With [longrangecolor](../tracks/file-tracks.md#longrangecolor), each valid row color takes priority over the track colors.

- `scoreScale`, `scoreMax`, `scoreMin`: these work like [yScale](#yscale), [yMax](#ymax) and
  [yMin](#ymin), for the interaction scores. With `scoreScale` set to `fixed`, the colors go from
  `scoreMin` to `scoreMax`.
- `scalePercentile`: with an `auto` score scale, the score at this percentile of the interactions in
  view is used as the maximum. Default: 95.
- `lineWidth`: the width of the lines in pixels in `arc` and `flatarc` modes. Default: 1.
- `minValueFilter`, `maxValueFilter`: interactions with a score below `minValueFilter` or above
  `maxValueFilter` are not drawn.
- `bothAnchorsInView`: `true` draws only the interactions whose two ends are both in the view.

`color` and `color2` are the colors of the interactions (default `#B8008A` and `#006385`).

### Options for genome alignment tracks

For `genomealign` tracks, `primaryColor` is the color of the reference genome (default `darkblue`)
and `queryColor` the color of the other genome (default `#B8008A`).

### Options for qBED tracks

`logScale`, `show`, `sampleSize`, `markerSize` and `opacity`, see the
[qBED example](./example_datahub.md#example-qbed-track).
