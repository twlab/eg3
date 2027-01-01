# Opening a pangenome graph on demand

Try the [illustrated walkthrough](https://github.com/twlab/eg-pangenome-demo) or prepare a matching index with [gbz-pathindex](https://github.com/twlab/gbz-pathindex). The new reader uses the same [public graph and compact path index](phase-19f.md). No rebuild or server change is needed.

## What the reader fetches

Each part of the checksum table contains SHA-256 digests for up to 2,048 consecutive 64 KiB graph blocks. For remote pairs the dedicated graph worker opens the path index in a separate SQLite WebAssembly instance. This lets the synchronous graph read callback fetch a missing part without re-entering the graph's SQLite engine. Every fetched graph block, including a short final block, must still match its digest before SQLite receives it. A missing checksum in an untouched part is discovered when the reader first needs it. The reader keeps up to eight decoded parts (512 KiB), in addition to the existing block and page caches. The additional engine has its own memory cost. Local pairs share one engine and load the complete checksum table.

For the published HPRC v2.1 index the graph worker includes a 22,233-byte JSON menu before bundling. It contains all 219 indexed reference entries and one representative row for each of 462 donor haplotypes. This avoids scanning 18,159 contig groups just to populate a dropdown. The worker requires the exact index URL, strong index ETag and expected graph digest to use the menu. Other pairs discover their own paths through SQL. The reader looks up the actual contig, fragment bounds and projected coordinates in the files when needed. No menu row supplies a donor mapping.

After a first 64 KiB index read, adjacent requests initially fetch two blocks and longer sequential scans fetch up to eight. Graph blocks are read individually. A new graph connection starts with empty caches.

## Parallel startup for HPRC v2.1

The worker first reads the path index header and manifest. The [startup plan](../eg-browser/src/components/pangenome/gbz/hprcPicker.ts) requires the exact graph and index URLs, both file sizes and ETags, the graph SHA-256 in the manifest and index format 2. Other pairs follow the usual on-demand path. No files need to be regenerated.

For this pair the worker can predict the SQLite pages needed to open the graph before the first coordinate query. It issues three graph ranges and six index ranges together. These cover the graph header, the first ReferenceIndex lookup, the corresponding checksum pages and the first anchor lookup. One request covers three adjacent index blocks that previously took two requests. The worker checks each response and passes each graph block through the existing digest check before SQLite sees it. Bounds, donor locations and the interval itself still come from the selected files on demand.

The block offsets describe this particular SQLite layout. A new build of either database can move the pages even if names and coordinates stay the same. When changing the preset, disable the old plan, record the ordinary open reads with `TRACE_RANGES=1` and verify the new layout before enabling any hints. Restrict hints to blocks shared across opens, excluding chromosome and locus lookups. Compare the exact block sets, payloads, labels and projected coordinates with the plan disabled and enabled. The generic reader can serve a new release without hints.

At hg38 chr6:31502001-31505200 the first comparison now takes 28 range GETs for the same 2,031,616 payload bytes as the 29-GET reader. The benefit comes mainly from overlapping independent reads. Actual time depends on the connection. The comparison below predates parallel startup.

## Historical comparison

The same Chrome benchmark opened the hg38 preset at chr6:31502001-31505200 using GRCh38#0, HG00438#1 and HG00438#2. Three alternating fresh browser launches per build contacted both public hosts. The HTML and scripts came from each local Full build. The benchmark isolates the graph by using just a ruler in the main browser.

| Metric for the first comparison | Previous reader (370baf58c) | On demand |
| --- | ---: | ---: |
| Graph bytes | 655,360 | 655,360 |
| Path index bytes | 8,155,136 | 1,376,256 |
| Total graph and index bytes | 8,810,496 | 2,031,616 |
| Range GETs | 40 | 29 |
| Elapsed seconds, three runs | 6.863, 7.371, 6.886 | 4.849, 4.850, 4.896 |

The 76.9% transfer reduction covers requested graph and index payloads only. It excludes the application, WebAssembly, request headers and preflight traffic. Elapsed times include worker startup and depend on the network and cache state. These observations describe one example. Different regions and user-supplied graphs may require more reads. All six runs returned the same three intervals. View changes, one zoom and one pan needed no extra ranges in this example.

## Reproduce

Use the files in the [compact build guide](phase-19f.md#build-and-check-a-pair). Build the Full browser with Node 22.16 or later and Yarn Classic. The preset test simulates the public hosts using the matching local files. The hosted test makes live requests. Both verify the displayed coordinates and compare the available donor and reference options against a full SQL query.

```sh
yarn package:browser
node scripts/benchmarks/hprc.mjs "$input" "$compact" eg-browser/dist --preset
node scripts/benchmarks/hprc.mjs "$input" "$compact" eg-browser/dist --hosted
```

Use the same benchmark script against each built directory. Omit the flag for simulated manual URL entry or use `--files` for local file selection. Set `TRACE_RANGES=1` to log offsets and lengths in 64 KiB units.

When the preset changes, verify the pair and regenerate the menu from the new **local** path index.

```sh
node scripts/benchmarks/hprc-picker.mjs "$compact" > eg-browser/src/components/pangenome/gbz/hprc-picker.json
```

Update the URLs, graph digest, index ETag in `hprcPicker.ts`, regression tests and benchmark fixtures together. Keep prior release files available. See [upstream release checks](phase-19d.md#track-upstream-changes).
