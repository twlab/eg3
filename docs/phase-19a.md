# Phase 19A · Comparing haplotypes in EG3

This prototype lives on `codex/phase19a-pangenome`. It reuses the graph traversal from Chad’s [IntegratePb](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409) in a separate, resizable panel below the reference tracks. The Full browser loads the panel on demand. Basic and embedded viewers keep their existing controls.

For the subsequent remote reader, offline indexer and a worked MICB query, see [how EG3 reads and compares pangenome paths](phase-19b-graph-reads.md).

## Try it on this branch

1. Open **hg38** or **CHM13 v2.0** in the Full browser and select **Apps → Pangenome**.
2. Choose **MICB** or **KIR3DL1**. This moves the reference browser to a covered interval and opens the [bundled HPRC release 1 example](../eg-browser/src/components/pangenome/example/README.md). You can start without preparing any files.
3. Compare the two HG00438 haplotypes or choose another pair. The ruler follows the reference. Each row reports its own contig, coordinates and orientation. Coordinates shown in the panel are one-based and inclusive.
4. Pan or zoom using the main browser. Choose **Linear** to see aligned blocks, **Tube** to see where paths diverge, or **Variants** to inspect sequence differences between shared anchors. Only the selected paths contribute to the display. A blank interval does not establish that the samples have identical sequences.
5. Drag the top edge to resize, or focus it and use the up and down arrow keys. Collapse the panel to keep the comparison open. Closing it or switching sessions releases the graph.

## Open a local graph

Choose **Open graph** and select a GBZ-base SQLite database (`.gbz.db`). Choose the indexed reference built from the exact assembly in the main view and confirm the match. A contig named `chr6` can refer to different sequences in different assemblies. The reader opens the file read-only in a worker and keeps it out of saved sessions and share links. Reopen the file after reloading.

- Convert raw `.gbz` files with GBZ-base first. For small standard version 4 databases up to 8 MiB, the worker can build a temporary in-memory index, subject to limits on paths, visits and decoded data. Larger databases require the populated `Nodes.path_handles` index used by IntegratePb. An empty index is an error.
- Use a single reference interval up to 150 kb within one covered graph fragment. If the window extends beyond the graph, the panel offers a covered region. Leave Region Set View to follow a single chromosome.
- Local files and the two examples are supported. Remote graph URLs, saved graph sessions and independent assay tracks for each haplotype remain future work. The release 1 example cannot establish a coordinate match for the Year 2 assay catalog. The reference tracks stay in their original coordinate system.

## How to test

Run `node eg-browser/scripts/package-browser.mjs` from the workspace root, then `node scripts/check-panels.mjs` with Chrome available. The [panel test](../scripts/check-pangenome.mjs) checks loading on demand, reference changes, alignment with the main ruler, pan and zoom, all three displays, invalid files and reopening a local graph. Use `node eg-browser/scripts/package-browser.mjs --basic` to check that the graph viewer, example and SQLite runtime stay out of Basic.

## What Chad built

[IntegratePb at bae567f](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409) contains a graph browser. Its [worker](https://github.com/twlab/eg3/tree/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/getRemoteData/gbz) reads SQLite pages from a local file or HTTP byte ranges. A [session](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/components/pangenome-home/openPangenomeSession.ts#L25-L90) makes one reference contig the coordinate system. The selected haplotypes share one graph query. The [track picker](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/core/hprc/hprcCatalog.ts) supports methylation, expression, accessibility and chromatin conformation.

The most recent common ancestor of this branch and [v64.11.0](https://github.com/twlab/eg3/commit/9f156b2502153e8b6482e9100f79725956b3bf0a) is [v62.0.0](https://github.com/twlab/eg3/commit/adf4c7cfdb85ad82cd6cabc2ca359a55dffc7a12). Chad’s branch has 83 commits beyond that ancestor. A trial merge reported conflicts in 29 files, including the track manager and alignment calculator. More importantly, the [graph layout](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/components/GenomeView/TrackComponents/PangenomeComponents/fetchPangenomeData.ts#L60-L74) assumes it has exclusive control of horizontal positions. EG3 already uses that space for [HPRC pairwise alignments](../eg-browser/src/lib/hprcTracks.ts).

## Original IntegratePb evaluation in Chrome

The unmodified EG3 branch built with Vite. Building the upstream converter on Rust 1.90 required temporary compatibility edits for text decoding and file naming. Its SQLite writer was unchanged. The two preset URLs returned HTTP 403 to range requests from the test network and failed in Chrome. The following results use the small public [MICB/KIR3DL1 example](https://github.com/jltsiren/gbz-base/tree/2b230632b370ec3fb4a789059abd26960f44cd88/test-data). Whole-genome performance and live HPRC assay overlays remain unverified.

| Input | Observed result |
| --- | --- |
| GBZ-base 0.7.1 output, database version 4 | SQLite reported `no such column: path_handles`. The [upstream table](https://github.com/jltsiren/gbz-base/blob/2b230632b370ec3fb4a789059abd26960f44cd88/src/db.rs#L413-L419) lacks the field used by the [reader](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/getRemoteData/gbz/sqliteWasmSource.ts#L50). |
| Copy with an empty column | The picker opened. Four known haplotypes appeared absent. An unusable index needs its own error message. |
| Copy with sampled path positions | Linear, Tube and Variants rendered. Three of the four test haplotypes ran in reverse. The four linear coordinate labels matched a second copy indexed at every node visit. |
| Same file served through simulated cross-origin HTTP 206 responses | All three modes rendered. The linear coordinate labels matched the local file. |

## Reproduce the original IntegratePb comparison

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

## Next steps before broader use

1. Verify the original builder and index format against a named HPRC graph release. Test remote range reads, peak memory, repeated pans and recovery on chromosome-scale data before recommending larger graphs.
2. Match assays by graph release, assembly, sample, haplotype and contig. Keep all mapped fragments, including reversed segments and gaps. In the original [range cache](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-browser/src/components/pangenome-home/useContigRanges.ts#L19-L20), a selected `#1` could fall back to `#0`. The original [Tube and Variants layouts](https://github.com/twlab/eg3/blob/bae567f73e5cb2777aec0ed4fea56b05f27b7409/eg-tracks/src/components/GenomeView/TrackComponents/PangenomeComponents/fetchPangenomeData.ts#L280-L309) could fetch several pieces while placing annotations only on the longest one.
3. Consider navigation from a haplotype back to the reference only for unambiguous mappings. Use versioned public manifests for sharing and keep local handles and private URLs out of persisted links.
