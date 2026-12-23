# Phase 19A · Comparing haplotypes in EG3

**Proposal for review.** Keep the current browser on its reference and open a linked graph panel at the same locus. Start with one sample and two haplotypes. Give each row its own contig, coordinates, strand and matching epigenome tracks. Let the user add samples or switch from **Linear** to **Tube** or **Variants** without reopening the region.

## What Chad built

[IntegratePb at bae567f](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409) contains a graph browser. Its [worker](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/getRemoteData/gbz) reads SQLite pages from a local file or HTTP byte ranges. A [session](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/components/pangenome-home/openPangenomeSession.ts#L25-L90) makes one reference contig the coordinate system. The selected haplotypes share one graph query. The [track picker](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/core/hprc/hprcCatalog.ts) supports methylation, expression, accessibility and chromatin conformation.

The most recent common ancestor of this branch and [v64.11.0](https://github.com/twlab/eg3/commit/9f156b2502153e8b6482e9100f79725956b3bf0a) is [v62.0.0](https://github.com/twlab/eg3/commit/adf4c7cfdb85ad82cd6cabc2ca359a55dffc7a12). Chad’s branch has 83 commits beyond that ancestor. A trial merge reported conflicts in 29 files, including the track manager and alignment calculator. More importantly, the [graph layout](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/components/GenomeView/TrackComponents/PangenomeComponents/fetchPangenomeData.ts#L60-L74) assumes it has exclusive control of horizontal positions. EG3 already uses that space for [HPRC pairwise alignments](../eg-browser/src/lib/hprcTracks.ts).

## What worked in Chrome

The unmodified EG3 branch built with Vite. Building the upstream converter on Rust 1.90 required temporary compatibility edits for text decoding and file naming. Its SQLite writer was unchanged. The two preset URLs returned HTTP 403 to range requests from the test network and failed in Chrome. The following results use the small public [MICB/KIR3DL1 example](https://github.com/jltsiren/gbz-base/tree/2b230632b370ec3fb4a789059abd26960f44cd88/test-data). Whole-genome performance and live HPRC assay overlays remain unverified.

| Input | Observed result |
| --- | --- |
| GBZ-base 0.7.1 output, database version 4 | SQLite reported `no such column: path_handles`. The [upstream table](https://github.com/jltsiren/gbz-base/blob/2b230632b370ec3fb4a789059abd26960f44cd88/src/db.rs#L413-L419) lacks the field used by the [reader](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/getRemoteData/gbz/sqliteWasmSource.ts#L50). |
| Copy with an empty column | The picker opened. Four known haplotypes appeared absent. An unusable index needs its own error message. |
| Copy with sampled path positions | Linear, Tube and Variants rendered. Three of the four test haplotypes ran in reverse. The four linear coordinate labels matched a second copy indexed at every node visit. |
| Same file served through simulated cross-origin HTTP 206 responses | All three modes rendered. The linear coordinate labels matched the local file. |

## How to reproduce the example

Use Node 22.16 or newer with the EG3 workspace dependencies installed. Start at the EG3 repository root. The [fixture builder](../scripts/prepare-pangenome-example.mjs) reads Chad’s two decoder files from the pinned Git commit. Fetch that history once if missing. Generate the original database with a current Rust toolchain or use an existing copy made from the same example.

```sh
git fetch origin IntegratePb
work=$(mktemp -d)
git clone https://github.com/jltsiren/gbz-base.git "$work/gbz-base"
git -C "$work/gbz-base" checkout --detach 2b230632b370ec3fb4a789059abd26960f44cd88
source_dir="$work/gbz-base/test-data"
cargo run --manifest-path "$work/gbz-base/Cargo.toml" --no-default-features \
  --bin gbz-base -- construct "$source_dir/micb-kir3dl1.gbz" -o "$work/original.db"
node scripts/prepare-pangenome-example.mjs "$work/original.db" \
  "$source_dir/micb-kir3dl1.gfa" "$work/micb-indexed.gbz.db"
```

The script checks 307,248 node visits across 169 paths in both directions against the GFA, indexes every hundredth visit and the final visit of each walk, then reads the entries back with Chad’s decoder. It only accepts this small example, works on a copy and refuses to overwrite the destination. The resulting file is for development. The full graph needs a streaming indexer.

To try the reviewed UI in a separate worktree, run the following in the same shell.

```sh
git worktree add --detach "$work/viewer" bae567f73e5cb2777aec0ed4fea56b05f27b7409
(cd "$work/viewer" && yarn install --frozen-lockfile --ignore-scripts)
(cd "$work/viewer/eg-browser" && ../node_modules/.bin/vite build && ../node_modules/.bin/vite preview --host 127.0.0.1)
```

Open the preview’s `/browser/` page. Choose **Pangenome Browser → Load data → Choose a file** and select `micb-indexed.gbz.db`. Paste this into **Quick query** and choose **Go**.

```text
CHM13#0#chr6:31355500-31358700 | HG00438#1 HG00438#2 HG00621#1 HG00621#2
```

## Recommended integration order

1. **Verify the graph and track coordinates.** Get the exact database builder revision and anchor format used for the HPRC release. Validate a named release, reference, sample, haplotype and contig together before attaching an assay. A shared sample name alone cannot establish a coordinate match. Check for an unsupported schema or missing index before opening a session.
2. **Start with a linked linear view.** Load the reader and [visualizations](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/components/GenomeView/TrackComponents/PangenomeComponents/Visualization) on demand in Full. Reuse the [linked panel layout](../eg-tracks/src/components/GenomeView/LinkedViews.tsx). The main viewport drives queries. Show mapped segments and explicit gaps. Offer reverse navigation only for unique mappings. For Region Sets or multi-contig views, ask which interval to inspect.
3. **Test coordinate failures before enabling overlays.** Preserve `sample#haplotype#contig` through the [range cache](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/components/pangenome-home/useContigRanges.ts#L19-L20), session and worker. A selected `#1` can currently fall back to `#0`. Reject the exact gap `[100,200)` between pieces `[0,100)` and `[200,300)`. Test reversed and split loci in every mode. [Tube and Variants](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/components/GenomeView/TrackComponents/PangenomeComponents/fetchPangenomeData.ts#L280-L309) can fetch several pieces while placing annotations on only the longest piece.
4. **Measure and protect real sessions.** Test repeated pans, stale request cancellation and peak memory before changing the 150 kb Linear/Tube limit. The current per-source cache ceilings are 2 GiB of file blocks plus 256 MiB of decoded records. Use versioned public manifests for sharing. Keep local handles and private URLs out of persisted links and prompt for reconnection on reload.
