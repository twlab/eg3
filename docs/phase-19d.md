# Match a path index to a pangenome release

Use a separate `.pathindex.db` path index to keep the original GBZ-base v4 graph at its existing location. Each index belongs to a specific sequence of file bytes. An assembly name, release label or URL can stay the same when the bytes change.

## Open a pair

In the Full browser, choose **Apps → Pangenome**.

- **Open file** lets you select the original `.gbz.db` and its `.pathindex.db` together. Select both in one file dialog, in either order. Existing `.eg3.db` indexes still work. You can rename one to `.pathindex.db` without rebuilding it.
- **Open URL** accepts the public graph and an optional **Path index URL**. The files can live on different hosts. Use direct public HTTPS addresses without credentials or query parameters. Use a trusted index provider because the index supplies the path assignments.
- Choose the reference that matches the browser assembly, then link the view. The code next to **Graph** is the first 12 hexadecimal digits of the expected source SHA-256. Hover for the full value. **Index v1** identifies the original sampling format and **Index v2** the [compact format](phase-19f.md).

A self-contained indexed graph still opens on its own. For an original graph up to 8 MiB, EG3 can build temporary positions subject to its existing memory and traversal limits. Files and addresses stay out of saved sessions.

## Prepare a separate index

Use a closed, standalone SQLite database with an indexed reference. Start from the original graph before any `path_handles` column was added. The [indexer](../scripts/index-pangenome.mjs) requires the workspace dependencies and Node 22.16 or newer. It reads the full source once for checksums and walks the paths in both directions. It needs temporary disk space for sampled positions. The current sidecar format supports source files up to 32 GiB.

For a local graph, follow the [MHC example](phase-19c.md) through the `gbz-base construct` command, then run the following from the repository root.

```sh
node scripts/index-pangenome.mjs mhc.gbz.db mhc.pathindex.db --sidecar --cache-mib=4
node scripts/check-pangenome-version.mjs mhc.pathindex.db mhc.gbz.db
```

For a hosted graph, record the **exact quoted strong ETag from the response that supplied the source file**. Keep a release record with the assembly, graph URL, byte size, ETag, full SHA-256 and index URL. Set `GRAPH_URL` to the direct public URL and `WORK` to a new empty directory. Run the following from the repository root with curl supporting `--etag-save`. The first command downloads the entire graph.

```sh
curl -fS --etag-save "$WORK/graph.etag" -o "$WORK/graph.gbz.db" "$GRAPH_URL" &&
node scripts/index-pangenome.mjs "$WORK/graph.gbz.db" "$WORK/graph.pathindex.db" \
  --sidecar --cache-mib=4 --etag="$(cat "$WORK/graph.etag")" &&
node scripts/check-pangenome-version.mjs "$WORK/graph.pathindex.db" "$WORK/graph.gbz.db" &&
node scripts/check-pangenome-version.mjs "$WORK/graph.pathindex.db" "$GRAPH_URL"
```

The ETag is a server validator, separate from the file digest. Uploading identical bytes to a different host can produce a different ETag. For a mirror with its own ETag, use the matching validator or build without `--etag` if the host exposes its strong ETag. Do not paste an arbitrary ETag into a release record.

## Track upstream changes

1. Publish the index under a new path for each release, for example `graphs/v2.1/grch38/graph-<digest-prefix>.pathindex.db`. Include the assembly so a CHM13 index cannot be mistaken for the GRCh38 one. If the ETag changes while the bytes stay the same, give the new index a fresh revision as well.
2. Check the new pair against a known locus before updating any catalog entry. Update the two links together. Keep the previous index for users who still have access to its original graph.
3. Recheck the upstream version before publication and periodically, for example weekly. The [checker](../scripts/check-pangenome-version.mjs) below sends one conditional HTTPS HEAD request. It requires an ETag pinned at build time. For a local filename the same command streams the whole source and compares its byte size and SHA-256.

```sh
node scripts/check-pangenome-version.mjs "$WORK/graph.pathindex.db" "$GRAPH_URL"
```

| Exit | Meaning | Action |
| --- | --- | --- |
| 0 | Size and ETag match remotely, or size and full digest match locally | Keep the existing pair. |
| 1 | Version mismatch, including HTTP 412 | Stop advertising the mismatched pair. Verify the new release, rebuild and test before switching. |
| 2 | Inconclusive, for example a network failure, missing headers or a missing pin | Retry or investigate access. Keep existing files intact. |

A check of a fixed URL detects replacement at that location. Discovering a new release in another folder requires checking the publisher's release listing. No scheduled job, upload or automatic catalog change is enabled by these commands.

## Browser safeguards

The index stores its format version, byte count, full SHA-256, optional ETag and a SHA-256 checksum for every 64 KiB graph block. The browser checks the length and verifies fetched blocks before SQLite can use them, including the final short block. The full digest is for offline verification and labeling. Opening an interval does not read the whole graph. Changes in unread blocks are detected when accessed, unless the host rejects the stale version first. A mismatch stops the query. Reopen with a matching pair to clear the worker's cached data.

Both remote hosts must allow CORS and serve byte ranges with HTTP 206 and exposed `Content-Range`. Serve uncompressed files. Expose a strong `ETag` on the index host. A pinned graph host must allow the `If-Match` request header in CORS. EG3 sends the pinned value on every graph request and rejects a stale response. Without a pin the [usual ETag and small snapshot rules](phase-19b-graph-reads.md) apply.

In Chrome the two [HPRC v2.1 objects](phase-19c.md#hprc-release-2) accepted matching conditional ranges and returned HTTP 412 for a stale ETag. Anonymous reads with the actual S3 version IDs returned 403. [S3 documents the conditional request and separate version permissions](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html). See [whole-genome indexing](phase-19e.md) for the GRCh38 build and measurements.

## Reproduce the regional measurements

```sh
yarn package:browser
node scripts/benchmarks/pangenome.mjs mhc.gbz.db eg-browser/dist mhc.pathindex.db
```

The ten-path MHC test produced a 512,000-byte sidecar for a 10,301,440-byte original. Its 19,646 sampled positions occupy 18,575 sparse rows. It contains compact paths and lengths, with sequences and reference checkpoints read from the original. Three cold Chrome runs on the locally served pair each used nine requests totaling 564 KiB for the first view, including 180 KiB of index data. The Linear, Tube and Variants chart markup matched the [embedded index comparison](phase-19c.md). The small graph cannot predict the size of a full HPRC index.
