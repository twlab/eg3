# Rebuilding the HPRC overview

The overview summarizes graph topology along GRCh38#0 in the HPRC release 2 Minigraph-Cactus v2.1 database. Browser clients use the precomputed JSON for chromosome and genome views. No graph traversal runs on the server.

With Node 22 and workspace dependencies installed, point GRAPH and IDX at the local GRCh38 graph and its matching path index. The [preset](../../eg-browser/src/components/pangenome/hprc.ts) identifies both public sources. Both databases open read-only. Run from the repository root.

```sh
node scripts/benchmarks/hprc-overview.mjs "$GRAPH" "$IDX" > overview.json
cmp overview.json eg-browser/src/components/pangenome/example/hprc-overview.json
node --test scripts/benchmarks/hprc-overview.test.mjs
```

The builder checks the graph size and SHA-256 against the path index. It requires one indexed, complete path per canonical chromosome (1–22, X, Y and M). It compares each first graph position to the index, follows the reference using EG3's GBWT reader and checks the final length. Missing, fragmented or truncated paths stop generation. The builder visits each reference occurrence in sequence, including repeated visits to a handle. It uses up to four workers and keeps just the bin counts and the current graph record for each walk.

Each 100 kb bin stores three integers.

- **called** counts A, C, G and T in the reference sequence inside the bin.
- **nodes** counts reference node visits whose last base is within the bin and is A, C, G or T.
- **branches** counts the subset of those visits with at least two distinct outgoing oriented node handles. The GBWT endmarker is excluded. A three-way fork contributes one branch.

Bins are zero-based and half-open. Bin 315 on chr6 spans [31,500,000, 31,600,000). Its 100,000 called bases contain 3,058 node ends including 1,556 branch points. Aggregate bins by dividing summed counts by summed called bases and multiplying by 1,000. A bin with no called bases has an undefined rate. Rates in partially masked bins or short final bins can have a small denominator.

The graph-wide successor set includes all samples regardless of the current haplotype selection. Two paths taking the same edge contribute only one distinct successor. Splitting a long sequence into linear nodes increases the node count without creating a fork. Different graph construction choices, repeated sequences and shared graph contexts can change both metrics. These rates cannot determine the number of variants, allele frequency, structural-variant size or assay coverage.
