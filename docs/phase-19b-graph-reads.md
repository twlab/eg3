# How EG3 reads and compares pangenome paths

Open **hg38 → Apps → Pangenome → MICB** in the Full browser and select **HG00438#1** and **HG00438#2**. The browser shows a 3,200 bp window on chromosome 6. How does it find the corresponding sequence on two contigs that have different names, lengths and orientations?

The answer depends on two lookups. The reference index maps an hg38 position to a place in the graph. Sampled path positions identify which haplotype traverses a particular node and where that visit falls on its own contig. This walkthrough uses the [bundled HPRC release 1 example](../eg-browser/src/components/pangenome/example/README.md).

## Step 2 · Read the database in the browser

### What gets downloaded?

- **Bundled example.** Choosing MICB or KIR3DL1 fetches one complete 168 KiB database containing both loci. The [panel](../eg-browser/src/components/pangenome/PangenomePanel.tsx) wraps the response in a `File`. Switching loci in the open graph reuses it.
- **Local database.** The file picker supplies a `File` directly. The browser reads it locally. The graph stays out of saved sessions and share links.

Opening a graph starts a dedicated [Web Worker](../eg-browser/src/components/pangenome/gbz/worker.ts) running SQLite compiled to WebAssembly. The panel sends requests to open the graph, check coverage or query an interval. The worker replies with the matching request ID. Changing graphs or closing the panel terminates the worker and releases its caches.

### A hosted database on HTTPS

**Apps → Pangenome → Open URL** accepts a direct public HTTPS address without credentials, query strings or fragments. EG3 contacts that host directly. No EG3 server receives the URL or runs SQL. The reader keeps its connection in this tab. It does not add the address to saved sessions or sharing links.

To try a public example, paste the following address, click **Connect**, select **GRCh38#0** and click **Link to hg38**. Navigate to `chr6:31502001-31505200`.

```text
https://raw.githubusercontent.com/twlab/eg3/9f0512a2e9990867d5834f8c48afaf3134d3c875/eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db
```

The [remote reader](../eg-browser/src/components/pangenome/gbz/remote.ts) separates file offsets, measured in bytes, from genomic coordinates, measured in bases.

1. Probe the first 64 KiB using `Range: bytes=0-65535`. Require HTTP 206. If the host responds with 200, cancel the probe at the headers. A server ignoring ranges could otherwise send a large database for every page read.
2. Use `Content-Range` to check the start, end and total file size. For example, `bytes 0-65535/172032` describes the first 65,536 bytes of the bundled database. The reader reuses this block for the SQLite signature and opening reads.
3. On later cache misses, SQLite's synchronous `xRead` callback needs bytes immediately. A synchronous range request runs inside the worker. Check the exact range, response length, total size and strong ETag before accepting the data. A changed version or failed read stops the current graph. Reopen to clear all cached pages. An operation taking longer than 30 seconds terminates the worker.
4. If the host allows ranges but hides the total size or strong ETag, EG3 can use a small snapshot. It validates the SQLite header, including the change counter and page count. If the declared file fits within 8 MiB, it uses the entire file from one response and verifies the initial bytes. It never merges blocks from separate unversioned responses. Larger graphs require visible range and version headers.

In a Chrome test, the GitHub URL above returned 206 but hid the range metadata from JavaScript. The reader used a 64 KiB probe followed by one 168 KiB snapshot. To test selective retrieval separately, the [offline browser test](../scripts/check-pangenome.mjs) builds the index and pads the database with unused SQLite pages. Opening it and drawing KIR3DL1 took four range requests. This verifies the read mechanism. It cannot predict timings for a whole chromosome.

For S3 or another static host, use a versioned, direct HTTPS object URL. Serve the SQLite file without HTTP compression, support GET byte ranges and permit the browser origin with CORS. Expose `Content-Range` and `ETag` to JavaScript. Check that the host returns the requested interval on every GET. The initial probe can stop a full response early. Later synchronous requests validate the result after transfer. See [HTTP partial responses](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.7), [S3 GetObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html) and [S3 CORS settings](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ManageCorsUsing.html).

### How SQLite gets the bytes

SQLite requests a byte offset and a byte count through its virtual file system (VFS). EG3's [read-only VFS](../eg-browser/src/components/pangenome/gbz/fileVfs.ts) translates these into aligned 64 KiB blocks. For a local file, the worker calls `File.slice()` and reads the result with `FileReaderSync`. The synchronous read blocks only that worker. The VFS copies the requested portion of each block into SQLite's WebAssembly memory.

The example contains 42 SQLite pages of 4 KiB each. After the initial 16-byte signature check, the bundled example required three block reads from the already fetched file. The database fits in the cache, so subsequent queries can reuse all three blocks.

| Read order | File bytes, inclusive | SQLite pages | Contents in this file |
| --- | --- | --- | --- |
| 1 | 0–65,535 | 1–16 | Schema, tags and part of the node table |
| 2 | 131,072–172,031 | 33–42 | More nodes, the path table, reference checkpoints and their index |
| 3 | 65,536–131,071 | 17–32 | Remaining node pages |

SQLite can look up the reference near the end of this file before fetching nodes in the middle. The page numbers depend on how the database was built. A genomic coordinate alone cannot tell us the corresponding byte range.

| Layer | What EG3 retains | Limit |
| --- | --- | --- |
| File blocks | Recently accessed raw bytes | 256 blocks, up to 16 MiB |
| SQLite | Database pages | 8 MiB target |
| [Decoded records](../eg-browser/src/components/pangenome/gbz/store.ts) | Sequences, edges and traversal data reusable across pans | Above an estimated 32 MiB, evict the oldest entries down to 24 MiB |

These limits apply to separate caches. The worker also needs space for the query, indexes and result. A single query's record cache stops at an estimated 64 MiB and asks the user to zoom in.

### Four database tables, two kinds of index

The [SQLite reader](../eg-browser/src/components/pangenome/gbz/sqliteWasmSource.ts) checks the format in `Tags`, lists sample, haplotype and contig combinations from `Paths`, and requires an indexed reference. A **node** holds a piece of sequence. A **walk** is an ordered list of visits to oriented nodes. A stored path describes a particular sample's walk along a contig or fragment.

| Lookup | Question it answers |
| --- | --- |
| `ReferenceIndex` | Where can the reader start walking near a given base on the reference? |
| `Nodes.path_handles` or temporary anchors | Which path, orientation and base offset correspond to a sampled visit to this node? |

The example has a reference index but lacks `path_handles`. On opening, the worker [walks the paths](../eg-browser/src/components/pangenome/gbz/anchors.ts) in both directions, recording the first visit, every 100th step thereafter and the last visit. This temporary index leaves the file unchanged. It can require reading the entire graph once. The worker limits this fallback to 8 MiB of input, 20,000 paths, 4 million visits and an estimated 48 MiB of decoded records. Larger files need precomputed anchors. A present but unusable index produces an error.

### Precompute path positions for a regional graph

Run the [offline indexer](../scripts/index-pangenome.mjs) from the EG3 workspace with Node 22.16 or newer and the workspace dependencies installed. Start from a standard GBZ-base version 4 database with an indexed reference path. If you already have that database, skip the first command. [GBZ-base construction](https://github.com/jltsiren/gbz-base#gbz-base-construction) requires the separate upstream Rust tool.

```sh
gbz-base construct region.gbz -o region.gbz.db
node scripts/index-pangenome.mjs region.gbz.db region-v1.indexed.gbz.db
```

The tool opens the input read-only, creates a working copy beside the output, walks each path in both directions and stores sampled visits in a temporary SQLite table. It checks forward positions against the reference index, validates reverse lengths and decodes the written anchors again. It also adds an index over the path columns used for name and fragment lookups. It needs local space for the copy and temporary tables, and a filesystem supporting hard links. It refuses to overwrite an existing output. Open the resulting single database locally or put it on the static host.

New indexes include `eg3_path_lengths` so the browser can look up fragment lengths without walking to the end. Older graphs use the original traversal. To use less memory during preparation, append `--cache-mib=4` to the indexing command. This limits the estimated size of cached records. The process also needs memory for JavaScript objects and SQLite.

The test graph yields 3,588 sampled positions across 307,248 visits for 169 paths in both directions. These positions matched the independent GFA check in the [original review](phase-19a.md). See the [regional graph benchmark and HPRC v2.1 check](phase-19c.md) for measurements on a larger graph and the limits of direct S3 access.

## Step 3 · Turn the viewport into a graph query

### Find the first reference base

EG3 requires a single chromosome interval of at most 150 kb inside one covered reference fragment. A view spanning a gap cannot be resolved just by checking its two endpoints. The [panel](../eg-browser/src/components/pangenome/LinkedPlot.tsx) checks fragment bounds, waits 100 ms for rapid navigation to settle, skips obsolete queued queries and discards stale results.

The [interval query](../eg-browser/src/components/pangenome/gbz/subgraph.ts) for MICB makes the following conversions.

| Step | Value for the example |
| --- | --- |
| Displayed region, one-based inclusive | `chr6:31502001-31505200` |
| Internal interval, zero-based with exclusive end | `[31502000, 31505200)` |
| Matching path in `Paths` | `GRCh38#0#chr6`, path handle 1, fragment starting at 31,498,140 |
| First base relative to the fragment | 31,502,000 − 31,498,140 = 3,860 |
| Nearest indexed position at or before 3,860 | Path offset 3,310, oriented node handle 372, visit offset 8 |
| After 26 traversal steps | Oriented node handle 452, visit offset 3, starting at path offset 3,857 |
| First requested base | Offset 3,860 − 3,857 = 3 within that 158 bp node |

The **visit offset** selects a traversal through a shared node. The **base offset** selects a nucleotide within that node. Both happen to equal 3 in the last step. They are independent quantities.

### Follow the stored walks

1. **Walk along the reference.** A node can have several outgoing edges. Its Graph Burrows–Wheeler Transform (GBWT) record encodes which visits take each edge in runs. The [LF operation](../eg-browser/src/components/pangenome/gbz/record.ts) finds the run containing the current visit, then uses that visit's rank among all visits taking the same edge to find the next node and visit offset. Summing the sequence lengths advances the base coordinate.
2. **Collect neighboring nodes.** The worker follows the reference through the requested interval and expands from node ends by up to 32 bp of graph distance. It keeps whole nodes. This can include more than 32 bases beyond a viewport edge.
3. **Recover haplotypes.** EG3 stitches the recorded visits into walks, groups runs that follow the same edges and removes mirror copies. Where a short walk has no sampled position, the reader can follow up to 100 additional visits to identify it. Naming a walk this way leaves its displayed length unchanged.
4. **Resolve cuts and gaps.** If the local graph cuts through an alternate sequence, [walkOn](../eg-browser/src/components/pangenome/gbz/walkOn.ts) follows a selected path until it rejoins the reference, reaches a contig end or hits a limit of 100 kb or 3,000 nodes per extension. If a haplotype has no walk touching the visible reference, [locate](../eg-browser/src/components/pangenome/gbz/locate.ts) searches the flanks in 2 kb increments up to 100 kb on each side. It tries to trace a path across the interval. In this fallback the reader can enumerate the entire path table to find the selected sample’s path handles. For views under 10 kb, an additional check looks for paths spanning the entire window, such as a deletion with both ends outside the view.
5. **Return the subgraph.** The worker sends a structured object containing node sequences, edges, oriented path steps, intervals and placement information. For this MICB query the result contains 147 distinct node IDs and three walks of 130 steps each. Shared nodes appear in multiple walks.

### Project the result onto the ruler

The [projection](../eg-browser/src/components/pangenome/plot/projection.ts) computes reference positions from cumulative node lengths. It places each selected walk against the reference using shared nodes, handles reversed runs in the corresponding orientation and clips the result to the viewport. The reference sets the horizontal scale. Each row retains its own contig coordinates.

| Row | Displayed interval, one-based inclusive | Direction relative to hg38 | Bases | Differences |
| --- | --- | --- | ---: | ---: |
| GRCh38#0 | `chr6:31502001-31505200` | Reference | 3,200 | — |
| HG00438#1 | `JAHBCB010000040.1:24787096-24790294` | Reverse | 3,199 | 15 |
| HG00438#2 | `JAHBCA010000042.1:24915964-24919165` | Reverse | 3,202 | 3 |

When two walks diverge and rejoin, EG3 compares their intervening bases in reference orientation and trims identical prefixes and suffixes. It classifies the remainder as a substitution, insertion, deletion or replacement. For example, hovering over the first marker for HG00438#1 in **Variants** shows **G → A at chr6:31,502,371**. A count of 15 differences can correspond to a net length change of just one base.

Here is that first marker traced through the [original GFA](https://github.com/jltsiren/gbz-base/blob/2b230632b370ec3fb4a789059abd26960f44cd88/test-data/micb-kir3dl1.gfa). The numbers are node IDs. Both sample contigs run in reverse, so the diagram shows them in increasing hg38 order.

```text
GRCh38#0    232 ── 233 (G) ── 235
HG00438#1   232 ── 234 (A) ── 235
HG00438#2   232 ── 233 (G) ── 235
```

Node 232 ends at reference base 31,502,370 and node 235 starts at 31,502,372. The intervening base on HG00438#1 is position 24,789,924 on `JAHBCB010000040.1`. Its T on the contig's forward strand becomes A in reference orientation. This is why the panel can place the marker on the hg38 ruler while keeping the sample contig's own coordinates.

For an independent check, we applied the plotted differences back to the visible reference sequence in ascending reference orientation. The result matched the corresponding walk in the original GFA, reverse-complemented where necessary, in all 16 tested windows (two references, two loci, two donors and two haplotypes). This comparison checks these windows only.

The [SVG renderer](../eg-browser/src/components/pangenome/plot/GraphPlot.tsx) reuses this result for **Linear**, **Tube** and **Variants**. A clipped change of unequal lengths can lack an exact interior coordinate, so the panel labels the mapping partial. A blank row can reflect insufficient coverage or a search limit. Each count describes the selected haplotype relative to the chosen reference. Estimating population frequencies would require a separate analysis.
