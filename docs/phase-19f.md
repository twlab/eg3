# Compact HPRC path indexes

In the Full browser open **hg38 → Apps → Pangenome**. Choose **Open HPRC v2.1** to stay at the current locus or **Open at MICB** to move to `chr6:31502001-31505200`. The shortcut links GRCh38#0 to hg38 and initially shows HG00438#1 and HG00438#2. Change either donor using the dropdowns. The built-in collection requests data only after a click. The smaller release 1 examples remain available separately.

## Files and versions

The [HPRC graph](https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db) contains the DNA sequences, graph edges, compressed path traversal data and original reference index. The [WashU path index](https://washu-track-host.s3.amazonaws.com/public/hg38/pangenome/hprc/v2.1/a5d9a9ec9f4e/f2-4a39f72e897c/hprc-v2.1-mc-grch38.pathindex.db) maps visits to specific paths and coordinates. Each link downloads a large binary if opened directly. The browser reads both by range.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| HPRC release 2 Minigraph-Cactus v2.1 GRCh38 | 10,050,412,544 | `a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd` |
| WashU compact path index, format 2 | 1,918,005,248 | `4a39f72e897c3383cbc1af584ffa9a7b6072cc221e5a6ec84805e876cf3b8c0a` |

The **Graph** fingerprint in the panel identifies the expected graph bytes. **Index v2** identifies the sampling format. This version number is independent of the HPRC release. Older EG3 builds that only understand format 1 reject format 2. The updated reader accepts both formats, as well as indexes embedded in graph databases.

## Where the space went

Each sampled position records the visit offset in an oriented node, an identifier for the path and direction, and a base offset along the fragment. The original [whole-genome index](phase-19e.md) stored a position every 100 visits in both directions. We added the [reserved lock-byte page](https://www.sqlite.org/fileformat.html#the_lock_byte_page) to the table and index sizes reported by SQLite’s `dbstat` to account for the full size of each file.

| Index contents | Original bytes | Compact bytes |
| --- | ---: | ---: |
| Sampled positions in `eg3_anchors` | 8,627,150,848 | 1,908,043,776 |
| Checksums of 64 KiB graph blocks | 4,952,064 | 4,952,064 |
| Paths and lookup index | 4,280,320 | 4,280,320 |
| Fragment lengths | 716,800 | 716,800 |
| Manifest and schema | 8,192 | 8,192 |
| SQLite lock-byte page | 4,096 | 4,096 |
| **Total** | **8,637,112,320** | **1,918,005,248** |

The smaller format keeps all 53,150 paths, both orientations, the first and last visit on each path, the source fingerprint and all graph block checksums. It retains the original spacing on every indexed reference, including GRCh38 and CHM13.

For other paths, the [walker](https://github.com/twlab/gbz-pathindex/blob/main/src/walk.cpp) starts looking for the next checkpoint after 384 visits or 16,384 bases. It favors the same node on paths that share sequence, so SQLite can group multiple visits into one row. It takes a checkpoint after at most 512 visits or when the accumulated span reaches 24,576 bases, checked at node boundaries. The reader follows the original graph to recover intervening positions. Sampled visits fell from 768,226,490 to 196,278,276 and SQLite rows from 182,764,119 to 8,103,499.

This trades additional graph traversal for **77.8% less index storage**. A locus with longer gaps between samples can require more graph reads. Searches for a donor absent from the visible window still have a bounded search distance. The comparisons below test a subset of loci and do not establish equivalence at every complex rearrangement.

## Build and check a pair

The [standalone indexer](https://github.com/twlab/gbz-pathindex#rebuild-the-hprc-release-2-index) builds format 2 by default. To run the EG3 benchmarks, follow the [provider setup and download](phase-19e.md#reproduce-the-build) and continue in the same shell at the EG3 root. Keep the quotes in the downloaded ETag and use a new output directory.

```sh
mkdir -p "$work/compact"
compact="$work/compact/$graph.pathindex.db"
node "$indexer" build "$input" "$compact" --etag="$(cat "$work/graph.etag")"
node "$indexer" check "$compact" "$input"
node "$indexer" check "$compact" "$url"
```

To check the projected MICB coordinates with EG3’s workspace dependencies installed, run the following. See the [worked tutorial](https://github.com/twlab/eg-pangenome-demo) for the expected bases.

```sh
node scripts/benchmarks/hprc-projection.mjs "$input" "$compact"
```

The [original format 2 build](https://github.com/twlab/eg3/blob/370baf58c441ed673e2f6c8b70b0eca41bc29854/docs/phase-19f.md#build-and-check-a-pair) took 164 seconds on an M3 Pro, excluding the download. For a format 1 baseline, use `--format=1` as in the [provider guide](phase-19e.md#reproduce-the-build). When both are available, compare the rendered coordinates, gaps, orientation and sequence changes with the two commands below. The second covers 12 windows per chromosome across chr1–22, X and Y, cycling through all 231 diploid donors. The sizes span one base through 25 kb.

```sh
node scripts/benchmarks/hprc-compare.mjs "$input" "$index" "$compact"
node scripts/benchmarks/hprc-compare.mjs "$input" "$index" "$compact" --broad
```

All 24 selected windows and 288 broader windows produced identical projected lanes for this release. The broad run read 96.3 MB from the graph and 49.6 MB from the compact index, compared with 91.3 MB and 65.6 MB for the original. These are local SQLite reads, including cache effects.

## Test the hosted shortcut

After building the Full browser, the first command simulates the two hosts locally. The second contacts both public services through Chrome. Use the exact hosted pair for this test. Each host is limited to 100 range requests per run. The local files supply the expected sizes and source identity.

```sh
yarn package:browser
node scripts/benchmarks/hprc.mjs "$input" "$compact" eg-browser/dist
node scripts/benchmarks/hprc.mjs "$input" "$compact" eg-browser/dist --hosted
```

At MICB the first hosted comparison made 40 range requests for 8.40 MiB, including 640 KiB of graph data and 7.78 MiB of index data. The original pair used 8.87 MiB with simulated hosts. Much of the initial transfer is the checksum table and path list, which are the same size in both formats. On this connection, two cold Chrome runs with both hosts live took 6.9 and 7.4 seconds. Switching views, zooming in and panning once needed no additional graph or index requests in that window.

Before a new release, follow the [upstream version checks](phase-19d.md#track-upstream-changes). Publish to a fresh key that includes the graph and index digest prefixes. Check anonymous ranges and exposed `ETag` and `Content-Range` headers, then update the [preset](../eg-browser/src/components/pangenome/hprc.ts), its expected graph digest and the matching benchmark fixtures together. Keep older pairs available. Publication and updates are manual.
