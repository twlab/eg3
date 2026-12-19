# Phase 6A · Review of the 16 open EG3 reports

The comparison build used the [v63.0.0 source after the production release](https://github.com/twlab/eg3/commit/145d27427). Tests used synthetic files and isolated browser profiles. No reporter sessions were opened. The npm embed was checked separately with [wuepgg 62.0.2](https://www.npmjs.com/package/wuepgg/v/62.0.2).

## Changes to verify in the next release

| Report | Evidence and expected behavior |
| --- | --- |
| [#157 · Floating BigWig bars](https://github.com/twlab/eg3/issues/157) | Two tracks had identical positive values in view. A negative interval in the prefetched flank made one use only half of its 40 px row in v63. Both now draw from the bottom on the same 0–6 scale, including in SVG. The original screenshot shows a zero label with floating bars, while this reproduction had a negative label. Keep the original case open for confirmation with an all-positive example. |
| [#105 · Group scaling](https://github.com/twlab/eg3/issues/105) | The reporter confirmed the original blank tracks recovered. A fixed group still stopped calculations for later groups in one pass. Both orders now pass. In Chromium, changing one group from Auto to Fixed and back changed its two maxima from 12 to 10 to 12 while a separate group stayed at 12. |
| [#67 · Adjacent axis labels](https://github.com/twlab/eg3/issues/67) | Adjacent 5, 15 and 40 px rows previously overlapped. Ordinary axes now show zero, one or two endpoint labels according to the available space. Hover over the axis for its full range. Split methylation axes keep their own layout. |
| [#58 · Empty JASPAR rows](https://github.com/twlab/eg3/issues/58) | The old prompt depended on trailing whitespace. A 2,001 bp interval at 1,000 px now shows a zoom prompt without a retry action. At 2,000 bp the reader runs normally. |
| [#55 · Custom sequence names](https://github.com/twlab/eg3/issues/55) | Coordinate parsing already supported nonhuman contigs. The optional cytoband schema still assumed human chromosome names. The upload validator now accepts declared accessions and contigs such as `NC_045512.2` and `HG002#1#contig-42`, and checks membership, coordinates and stain values. See the [custom genome example](docs/use-the-browser/pick-genome.md#the-genome-file). |
| [#73 · Same-site URLs and local tracks](https://github.com/twlab/eg3/issues/73) | The bundled worker could not resolve a root-relative path against a blob URL. A synthetic bedGraph and its index now load from the site origin. A local indexed longrange track works in either selection order and retains its assembly. Missing and damaged indexes produce actionable messages. A real HTTP 404 still requires a file or server correction. |
| [#47 · Session naming](https://github.com/twlab/eg3/issues/47) | Each local session now has a visible Rename button. Keyboard renaming kept a different active session open. Selection mode hides Rename. See the [updated session panel](docs/use-the-browser/manage-sessions.md#switch-rename-and-duplicate-sessions). |

## Candidates for closure after review

| Report | Evidence |
| --- | --- |
| [#158 · BED height](https://github.com/twlab/eg3/issues/158) | The author withdrew the request. With seven overlapping features, Full mode produced heights of 100, 44 and 16 px at row limits of 20, 3 and 1. Density uses Height. The [BED guide](docs/tracks/file-tracks.md#bed) explains both controls. |
| [#63 · Floating panels](https://github.com/twlab/eg3/issues/63) | A dragged, pinned Help panel remained inside the viewport at 1440 × 820, 390 × 360 and 1440 × 820. It returned to its original desktop position. |
| [#104 · Broken group example](https://github.com/twlab/eg3/issues/104) | The [published guide](https://epgg.github.io/datahub/track_properties#group) already includes inline options and an example image. The revised guide adds fixed bounds. |
| [#82 · bedGraph hubs](https://github.com/twlab/eg3/issues/82) | The reporter confirmed recovery. The reader accepts an explicit index or appends `.tbi` to the data URL. Check [CORS and byte ranges](docs/tracks/file-tracks.md#configure-your-web-server-to-enable-cors) if loading fails. |
| [#78 · RHEL mirror](https://github.com/twlab/eg3/issues/78) | The [installation guide](docs/installation.md) describes serving the compiled browser under `/browser/`. The static build loaded in the browser checks. The original Apache development proxy was outside the test environment. |
| [#70 · Embedded gene navigation](https://github.com/twlab/eg3/issues/70) | With `showNavBar={true}`, clicking the coordinates and choosing a synthetic gene and isoform moved the published embed from chr7 to chr2. See [embed settings](docs/installation.md#search-resizing-and-remote-tracks-in-an-embed). |

## Follow-up work

| Report | Next check or implementation |
| --- | --- |
| [#115 · Local Hi-C on Edge](https://github.com/twlab/eg3/issues/115) | A synthetic local Juicer v8 file returned the expected contact in Chromium without a URL. A regression test covers this path. Confirm with a large file on Windows and Edge before closing. |
| [#84 · Embedded hubs and width](https://github.com/twlab/eg3/issues/84) | With a fixed viewport and no width prop, shrinking the parent from 1,340 to 820 px shrank the navigator from 1,304 to 784 px. Neither `dataHub` nor `dataHubUrl` fetched a test URL. For now, load a flat JSON array in the host application and pass `tracks`. Test any future URL prop against relative indexes, cancellation and parent resizing in the package itself. |
| [#72 · Cooler](https://github.com/twlab/eg3/issues/72) | EG3 has no Cooler reader. The [2022 adapter](https://github.com/lidaof/eg-react/blob/master/frontend/src/dataSources/CoolSource.js) queried HiGlass by tileset ID. Treat direct `.cool` and `.mcool` file support as a separate design choice. Start with a small known matrix and verify coordinates, resolution and contact counts before exposing a new track type. |

## Repeat the main checks

Run these commands from the repository root with the locked dependencies installed.

```sh
yarn workspace wuepgg3-track typecheck
yarn workspace wuepgg3-track test
yarn workspace eg-next test
yarn workspace eg-next build
yarn workspace eg3-docs build
```

For a visual check, open two 40 px BigWigs with a visible sequence of positive values 2, 6, 4 and 1. Place a negative interval only in the second file, just to the left of the viewport. Both rows should match. Pan until the negative interval enters view, check the second row has a centered zero and pan back. Use **Apps → Screenshot → Download SVG** to compare the plotted rows with the screen.
