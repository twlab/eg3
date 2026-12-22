# Local custom genome measurements

On this computer, the median time to prepare a synthetic 3 Gb FASTA fell from **12.04 s** to **9.5 ms** when a matching `.fai` was supplied. The index was already available in the second workflow. A user can reuse the index from the first scan while the FASTA remains unchanged.

![Six matched preparation times at each of 1 Mb, 100 Mb and 3 Gb. The indexed values cluster near 10 milliseconds while the scan values increase with sequence length.](preparation.svg)

**Figure. Preparation time for local FASTA files.** Each line joins two trials with the same input size in the same round. Blue circles show a supplied index and orange squares show a scan to build the index. Time runs from file selection to the assembly summary with **Save and open** enabled. The horizontal axis is logarithmic. Within each size, the six rows follow round order from top to bottom. The 18 matched pairs comprise 36 FASTA trials. The 18 annotation trials are reported separately below.

## Preparing and opening a reference

Medians in milliseconds from six technical repeats per row. The last column times a single batch of two 120-base intervals.

| Bases | Input | Prepare | Open to ruler | Fetch |
| --- | --- | ---: | ---: | ---: |
| 1 Mb | FASTA alone | 17.7 | 79.55 | 16.7 |
| 1 Mb | FASTA with index | 9.8 | 81.7 | 15.3 |
| 100 Mb | FASTA alone | 426.9 | 76.45 | 15.65 |
| 100 Mb | FASTA with index | 9.35 | 82.55 | 15.05 |
| 3 Gb | FASTA alone | 12,043.95 | 77.7 | 15.25 |
| 3 Gb | FASTA with index | 9.5 | 79.65 | 14.75 |

Subtracting the indexed preparation time from the scan time **within each round** gives the following differences. The median of paired differences can differ from the difference between the two medians.

| Bases | Median difference (ms) | Observed range (ms) |
| --- | ---: | ---: |
| 1 Mb | 7.95 | 5.00–13.30 |
| 100 Mb | 417.45 | 407.30–430.90 |
| 3 Gb | 12,034.35 | 11,936.20–12,231.00 |

## Building and searching a gene track

Each row summarizes six trials with the same indexed 100 Mb reference. Times are medians in milliseconds. The first suggestion includes the interface's 150 ms delay after typing. The last column starts when the user selects the suggestion.

| Loci | Transcripts | Build from GTF | First suggestion | Show both isoforms |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 200 | 17.8 | 160.55 | 20.2 |
| 5,000 | 10,000 | 129.55 | 177.15 | 22.05 |
| 50,000 | 100,000 | 1,168.05 | 237.45 | 23.95 |

## Scope and provenance

We used the Full build on one Apple M3 Pro computer with 18 GiB of memory, macOS 27.2.1 and headless Chrome 159.0.8154.108. All 54 trials passed their correctness checks. They shared a browser process and operating system caches. These descriptive results apply to local, uncompressed, single-sequence inputs with regular synthetic annotations. Results can vary with hardware, browser, sequence layout, transcript complexity and cache state. The experiment does not measure remote access, peak memory or total time from site launch to a fully painted view.

The [browser source](https://github.com/twlab/eg3/commit/9ff53b4ae063b26c7420f62a86a0078a8c9f022f) predates the addition of these scripts. The benchmark change added no application code. To repeat the original experiment, use the revision that introduced this results directory, which includes the scripts and example alongside that browser source. The release field in the build metadata is the inherited version label. These runs used a local build.

[Protocol and reproduction commands](../README.md) · [All observations](trials.csv) · [Medians and ranges](summary.csv) · [Environment and input hashes](environment.json) · [Figure source](../plot.py)
