# From genome overview to haplotype measurements

See the [illustrated walkthrough](docs/use-the-browser/apps.md#explore-the-genome-and-zoom-to-a-graph). These views use the HPRC v2.1 GRCh38 preset in the Full browser. They leave uploaded graphs, the release 1 example and GenomeAlign tracks available through their existing controls.

## Genome and chromosome navigation

At more than 150 kb or across multiple chromosomes, the viewer switches to a precomputed overview. A local interval can also open the map manually. The map loads on demand and checks the graph SHA-256 recorded in the path index. Opening the HPRC preset still requires its normal initialization reads. The map itself needs no additional graph or index ranges. Entering Region Set View pauses navigation.

The [overview builder and coordinate conventions](../scripts/benchmarks/hprc-overview.md) explain the two metrics. There are 30,895 bins on 25 GRCh38 paths, of which 1,520 have no called bases. In a 100 kb bin a shared node with three distinct outgoing handles contributes one branch point. Splitting the node in two with a single intervening edge adds one node end without creating a branch. Recomputing the overview is necessary for a different graph build.

## Epigenome

The [base-level projection](phase-19i.md) also feeds a native interval for each selected donor. A profile requires a single complete and consistently oriented traversal. Both reference and native intervals must be at most 150 kb. After verifying the catalog assembly, contig and length, EG3 retrieves the matching UCSC HPRC ONT BigWig and CAT bigGenePred data by byte range. A missing track can leave the other track usable. Up to three transcripts are drawn by length of overlap. The profile cache applies to the current comparison window.

The horizontal axes cover the actual lengths of each native sequence, including insertions. Shared coordinates connect through ribbons. The projection tests adjacent CG bases on both sequences. A CG in the donor alone is a gain if the reference pair is known and maps unambiguously. A known reference CG whose mapped donor pair is no longer CG is a loss. A native CG with no adjacent, unambiguous reference counterpart stays native only, including those in unequal replacements. Reversed intervals still use the forward native cytosine for the track lookup.

Export CpGs writes one-based positions, graph identity, native strand, context, measurement status and source. A zero value requires an exact one-base original measurement. Missing records and losses have no score. Reference positions for native-only sites stay empty.

## Walks

The panel queries a chosen interval of up to 3,200 bp with 32 bp of additional graph context. It expands the requested interval to reference node boundaries and reports the actual flanks. Insertion after takes a one-based position and requests both neighboring bases to test for a node boundary with an empty reference interior.

For each observed HG or NA sample and phase 1 or 2, the reader requires both flanks to occur once in the returned fragments, on the same contiguous path and in compatible orientation. It reverses a reverse traversal into reference order. The two reference paths do not enter the denominator. Exclusion counts cover observed paths only. A missing path cannot be classified. A reference-only row can have zero support.

Each group has the same ordered list of oriented internal nodes, excluding the anchors. A sample haplotype counts once toward each node it visits. The matrix uses topological order, with a sequence list for cyclic or large graphs. Export walks records the actual anchor IDs and positions, oriented nodes, spelled sequences, counts and sample labels. Keep the graph version with these files because node IDs are build-specific.

## Check the examples

Use the current [HPRC graph and index](phase-19f.md) locally with Node 22, the workspace dependencies and Chrome.

```sh
yarn workspace eg-next test
node --test scripts/benchmarks/hprc-overview.test.mjs
yarn package:browser
node scripts/benchmarks/hprc.mjs "$GRAPH" "$IDX" eg-browser/dist --preset
```

The replay checks the chromosome 6 bin at MICB and the node and walk counts in the repeat. With the HPRC genome catalog enabled, the public examples also allow these checks in Chrome.

| Example | Expected result with this release |
| --- | --- |
| MICB gene | 417 and 401 native CpGs on the two HG00438 paths |
| MICB insertion | 45 and 31 measured CpGs. The first path contains 15 inside the insertion |
| Insertion after chr6 position 31,498,631 | 9 walks on 462 spanning sample haplotypes. 97 have inserted sequence and 32 share the exact 178 bp walk |
| MICB repeat | 24 walks on 462 spanning sample haplotypes. 329 traverse node 163263769+ |

The two assay tracks in the examples belong to HG00438. A shared graph walk does not imply a shared measurement. Counts depend on the graph, selected anchors and available paths.
