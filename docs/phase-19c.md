# Regional graph performance and HPRC v2.1 access

To keep the upstream graph in place and publish just its path index, see [matching an index to the graph release](phase-19d.md).

Two experiments address different questions. A complete regional graph exercises the browser, including both haplotypes. A separate read-only experiment checks whether EG3 can find the MICB reference sequence in the public whole-genome graph. The [reader guide](phase-19b-graph-reads.md) explains how base coordinates become SQLite reads.

## Try the regional graph

Use the [vg team's MHC fixture](https://github.com/vgteam/vg_snakemake/tree/20a042ff436144ba990631c2067ae61d3c5a32fb/testdata). Its GRCh38 path spans 4,970,452 bases in a coordinate system called `MHC`. Entering these coordinates on hg38 chr6 would display the wrong region. The graph also uses `MCH` for the second HG00438 haplotype. EG3 preserves that spelling.

Clone [gbz-pathindex](https://github.com/twlab/gbz-pathindex#try-the-included-graph) beside the EG3 checkout. Start at the EG3 repository root with the indexer prerequisites and the [GBZ-base 0.7.1 converter](https://github.com/jltsiren/gbz-base/tree/2b230632b370ec3fb4a789059abd26960f44cd88). The converter here used the same Rust 1.90 compatibility edits to text decoding and filename handling as [the original test](phase-19a.md). Its SQLite writer was unchanged.

```sh
curl -fL -o mhc.gbz https://raw.githubusercontent.com/vgteam/vg_snakemake/20a042ff436144ba990631c2067ae61d3c5a32fb/testdata/mhc.gbz
echo 'a0b44236852d5659202a6855308020df05efd7c2be90645d341d94fb775df685  mhc.gbz' | shasum -a 256 -c -
gbz-base construct mhc.gbz -o mhc.gbz.db
node ../gbz-pathindex/gbz-pathindex.mjs build mhc.gbz.db mhc.pathindex.db
node ../gbz-pathindex/gbz-pathindex.mjs check mhc.pathindex.db mhc.gbz.db
```

1. In the Full browser choose **Add custom genome → Import JSON**. Open [mhc-demo.json](../scripts/benchmarks/mhc-demo.json), choose **View** and select **MHC-demo**.
2. Choose **Apps → Pangenome → Open file** and select `mhc.gbz.db` and `mhc.pathindex.db` together.
3. Choose `MHC-GRCh38#0` and **Link to MHC-demo**. Compare `MHC-HG00438#1` and `MHC-HG00438#2`.
4. At `MHC:2500001-2503200` the two displayed intervals should be `MHC:2444291-2447786` and `MCH:2494444-2497643`. Pan right once and back, then try **Tube** and **Variants**.

## Preparation

The measurements below used the historical single-file index. To reproduce that preparation, use a separate checkout of [EG3 revision 9f07db8](https://github.com/twlab/eg3/tree/9f07db836320d1b35073d796f52c4a7179eb805d) and follow its [embedded index instructions](https://github.com/twlab/eg3/blob/9f07db836320d1b35073d796f52c4a7179eb805d/docs/phase-19c.md#try-the-regional-graph). The standalone tool writes a separate index and uses different options.

The input database is 10,301,440 bytes with 157,913 nodes and ten paths. On macOS arm64 with Node 22.16.0, two runs of the offline indexer gave the following results. Each run started from the same database and created a new output. Times exclude `gbz-base construct`. Peak RSS comes from the second run with `/usr/bin/time -l`.

| Indexer | Wall time, seconds | Peak process RSS | Output bytes |
| --- | --- | --- | --- |
| [19B](https://github.com/twlab/eg3/tree/f16a1e53dc3920868c66dc414dda98745b4c2884) | 59.31, 59.05 | 880 MiB | 11,714,560 |
| 19C default | 4.09, 4.07 | 892 MiB | 11,718,656 |
| 19C with 4 MiB cache | 5.91, 5.88 | 206 MiB | 11,718,656 |

The original JavaScript implementation started a new iterator at each eviction, repeatedly scanning deleted entries in a large Map. The 19C implementation advanced one live iterator through the cache in insertion order. The smaller cache evicted more often.

Both versions visited 1,961,468 positions and verified 19,646 anchors. Comparing `Nodes.path_handles` by handle across all 315,826 oriented nodes found zero changes. Both 19C cache settings produced identical files. The extra 4 KiB holds fragment lengths that the indexer already computes and checks by walking each path in both directions. Older databases still work.

## Reading and rendering

Run the current benchmark from the EG3 repository root with the workspace dependencies and Chrome installed.

```sh
yarn package:browser
node scripts/benchmarks/pangenome.mjs mhc.gbz.db eg-browser/dist mhc.pathindex.db
```

The [benchmark](../scripts/benchmarks/pangenome.mjs) exercises a packaged Full build. Playwright serves the local files in response to the browser's real byte-range requests, intercepting all traffic. For a historical comparison, pass the embedded graph and the corresponding Full build directory, omitting the third argument. The measurements below cover three new Chrome 159 contexts per version at 1380 × 840. Request counts and payload bytes were identical across repeats for each version.

| Step | 19B requests / KiB | 19C requests / KiB | 19C median time |
| --- | --- | --- | --- |
| Connect to graph | 4 / 240 | 4 / 244 | 228 ms |
| Link and draw first window | 6 / 384 | 5 / 320 | 220 ms |
| Choose both HG00438 haplotypes | 0 / 0 | 0 / 0 | 189 ms |
| Pan right by 3,200 bases | 0 / 0 | 0 / 0 | 247 ms |
| Return to original window | 0 / 0 | 0 / 0 | 221 ms |
| Switch to Tube, then Variants | 0 / 0 | 0 / 0 | 24 ms, 35 ms |

The first view transferred 564 KiB, down from 624 KiB. The browser reads stored lengths to find reference bounds and can look up just the selected haplotype's path handles through a covering index when resolving missing paths. The chart markup matched across builds for all three views. Median page memory after the last view was about 19 MiB in both builds, sampled once per context with `measureUserAgentSpecificMemory` where available. This sample excludes the Node server and cannot establish peak browser memory.

Timings include UI actions and navigation debounce. Local transport cannot predict internet latency. Widely separated intervals or a larger graph can require new reads. The regional graph fits in the browser's 16 MiB block cache.

## HPRC release 2

The [GRCh38 folder](https://s3-us-west-2.amazonaws.com/human-pangenomics/index.html?prefix=pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/) contains `hprc-v2.1-mc-grch38.gbz.db` (10,050,412,544 bytes). The [CHM13 folder](https://s3-us-west-2.amazonaws.com/human-pangenomics/index.html?prefix=pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-chm13/) contains `hprc-v2.1-mc-chm13.gbz.db` (11,551,789,056 bytes). Both returned SQLite headers and HTTP 206. Chrome could read the total sizes in `Content-Range` but received no JavaScript-visible `ETag` from either object. The current browser can use a [pinned graph ETag](phase-19d.md#browser-safeguards) from a matching path index.

Run the [optional command-line check](../scripts/benchmarks/hprc-reference.mjs) with curl installed. It uses anonymous public reads and pins the tested GRCh38 object by ETag. It stops if the object changes or the request budget is exhausted. It runs separately from CI and the browser.

```sh
node scripts/benchmarks/hprc-reference.mjs
```

Using the browser's SQLite VFS and GBZ decoder, the test read 51 blocks of 64 KiB through 13 larger HTTP requests totaling 6.5 MiB. A reference checkpoint at zero-based offset 31,501,871 and 185 walk steps recovered all 3,200 bases at hg38 `chr6:31502001-31505200`. They matched the bundled MICB reference exactly. The SHA-256 digest was `1538bc71eb2e2dd1e35542c543dedad7d4bc58fbb93cbee6f2bd17fed25bdd61`.

The GRCh38 database contains both HG00438 contigs `CM089172.1` and `CM089191.1`. Neither is an indexed reference and the database lacks `Nodes.path_handles`. Finding the reference alone cannot identify the donor paths through a branch. The browser retains its limit on building temporary anchors. For whole-genome measurements and the current hosted pair, see [compact HPRC path indexes](phase-19f.md). Verify donor coordinates against matching assembly data before adding assay tracks.
