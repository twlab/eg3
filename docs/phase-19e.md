# Build a whole-genome path index

The HPRC Release 2 Minigraph-Cactus v2.1 graph for GRCh38 is already a GBZ-base v4 SQLite database. A provider can build the matching `.pathindex.db` once. Visitors use the existing Full browser and read the files in small ranges. The compiler and indexing workspace are only needed on the provider's machine.

## Reproduce the build

Use the [GRCh38 release folder](https://s3-us-west-2.amazonaws.com/human-pangenomics/index.html?prefix=pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/). The CHM13 graph needs its own index. Keep different releases in separate directories.

Start at the EG3 repository root with Node 22.16+, the workspace dependencies, curl with `--etag-save`, a C++17 compiler and SQLite 3.37+ development files. Use a little-endian Mac or Linux machine. The optional `--native` mode compiles two temporary executables using `c++` or the executable named by `CXX`. Choose a fresh local directory on a filesystem that allows executables and hard links.

```sh
set -e
graph=hprc-v2.1-mc-grch38
work="$HOME/graphs/v2.1/grch38"
mkdir -p "$work"
url="https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db"
input="$work/$graph.gbz.db"
index="$work/$graph.pathindex.db"
test ! -e "$input" && test ! -e "$index" || exit 1
curl -fS --etag-save "$work/graph.etag" -o "$input" "$url"
test -s "$work/graph.etag"
node scripts/index-pangenome.mjs "$input" "$index" --sidecar --native --etag="$(cat "$work/graph.etag")"
node scripts/check-pangenome-version.mjs "$index" "$input"
node scripts/check-pangenome-version.mjs "$index" "$url"
```

Keep the quotes in the server's ETag. The local check hashes the entire closed input. The remote check sends a conditional HEAD. If the upstream file changes, repeat in a new directory and switch both URLs together after verification. See [version checks, CORS and publication](phase-19d.md). A filename is a label. The browser also verifies checksums on the graph blocks it uses.

## How indexing works

1. Node reads the original in a read transaction and writes the graph fingerprint, checksums and path metadata to a temporary database.
2. [The walker](../scripts/pangenome/walk.cpp) reads the node table once, retaining sequence lengths and compact transitions in memory. Up to eight threads walk the paths forward and backward. They check indexed reference positions, equal lengths in both directions and the total visit count. Every hundredth visit and each final visit is saved to temporary files grouped by node range.
3. [The packer](../scripts/pangenome/pack.cpp) sorts one range at a time. For each sampled node it uses the widths needed for its offsets, path identifiers and base positions. It checks the encoding and writes sparse rows. The browser uses the same decoder as for regional graphs.
4. The CLI checks the row counts and source file identity before it makes the closed index visible. A failed run leaves the original in place and never replaces an existing output.

Memory usage depends on the largest node handle, the number of transitions and reference checkpoints. Temporary positions use 16 bytes each before filesystem overhead. The native mode requires handles below 2³⁰, path IDs below 2³¹, unsigned 32-bit fragment coordinates and path lengths, and at most 65,535 bases and visits per oriented node. It rejects unsupported inputs. The [JavaScript method](phase-19d.md) remains the default for smaller graphs. Its `--cache-mib` flag does not apply to native builds.

## Verify the browser

Open hg38 at `chr6:31502001-31505200` in the Full browser. Choose **Apps → Pangenome → Open file** and select both files together. Select **GRCh38#0 → Link to hg38** and compare **HG00438#1** and **HG00438#2**. These are the release 2 contigs. The bundled regional example uses a different graph.

Run the projection check and the three-context Chrome test with the same two local files. The latter needs a packaged Full build. Set `CHROME_PATH` if Chrome is outside its standard location. Set `RESULTS` to an existing directory to save the three screenshots.

```sh
node scripts/benchmarks/hprc-projection.mjs "$input" "$index"
yarn package:browser
node scripts/benchmarks/hprc.mjs "$input" "$index" eg-browser/dist
```

The default test fulfills all requests from the local pair while exercising the actual range reader. The following optional checks use Chrome's file picker and then the public HPRC graph with a locally simulated index host. Only the last command makes external requests, limited to 100 graph ranges of up to 64 KiB each.

```sh
node scripts/benchmarks/hprc.mjs "$input" "$index" eg-browser/dist --files
node scripts/benchmarks/hprc.mjs "$input" "$index" eg-browser/dist --public-graph
```

## GRCh38 results

These measurements apply to the v2.1 GRCh38 graph with SHA-256 `a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd` and ETag `"eaf5aa05b1f22aafcff32b94a18b34a9-1199"`. The Chrome check pins this release and asserts the three displayed intervals. If the source changes, verify the new graph before updating the expected values.

| Preparation | Measurement |
| --- | ---: |
| Original bytes | 10,050,412,544 |
| Path index bytes | 8,637,112,320 |
| Paths across 233 samples | 53,150 |
| Visits in both orientations | 76,806,891,770 |
| Sampled visits | 768,226,490 |
| Oriented nodes with at least one sample | 182,764,119 |
| Build time, excluding download | 251 s |
| Peak RSS reported by macOS time | 4.04 GiB |

One run used an Apple M3 Pro with 18 GiB of memory and Node 22.16.0. The time includes compilation, fingerprinting, traversal, packing and publication to a local filename. RSS is a process measurement. The temporary position files alone contained 12.3 GB before filesystem overhead. Allow at least 40 GB of free disk space for this example including the download, temporary files and completed index. Other graphs can need more. The local SHA-256, remote conditional HEAD and SQLite quick check passed.

The [projection test](../scripts/benchmarks/hprc-projection.mjs) clips the MICB comparison to one base, checks the coordinate on each path and reads the base from the graph steps independently of the plotted difference labels. Coordinates below are one-based.

| Path | Contig | Position | Base |
| --- | --- | ---: | --- |
| GRCh38#0 | chr6 | 31,502,371 | G |
| HG00438#1 | CM089172.1 | 31,454,265 | A |
| HG00438#2 | CM089191.1 | 31,430,910 | G |

The [Chrome 159 test](../scripts/benchmarks/hprc.mjs) used the Full build with a ruler and no other tracks. Timings cover opening the pair, linking GRCh38 and selecting the two haplotypes after the app loads. The three display modes produced identical screenshots between the simulated range test and the live graph test.

| Source | First comparison | Runs |
| --- | ---: | ---: |
| File picker | 0.56 s | 1 |
| Both range hosts simulated locally | 0.66 s median | 3 |
| Live HPRC graph, simulated local index host | 3.23 s | 1 |

The range tests used **41 GETs totaling 8.87 MiB** through the first comparison, including 640 KiB from HPRC's graph and 8,440 KiB from the index. This includes the graph checksum table and the list of available paths. Switching views, zooming in once and panning right once needed no additional requests in this window. Other intervals can require new blocks. The live test includes network latency only for the graph. A remotely hosted index will add latency and transfer costs. No upload or infrastructure change is part of the build.
