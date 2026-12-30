# Inspect a graph difference in the donor assembly

The Full browser's Pangenome panel links a graph position to the sequence of each selected path. Try hg38 → Apps → Pangenome → Open at MICB → Sequence → CpG changes. The [walkthrough](docs/use-the-browser/apps.md#check-a-cpg-on-two-haplotypes) covers the controls.

## From the graph to a base

The existing reader returns a bounded subgraph. Linear, Tube, Variants and Sequence share it. Changing displays, stepping through differences or typing an in-window coordinate reuses that result. Zoom here requests a new window, as does panning. The marker over the main tracks is temporary and does not edit the user's saved highlights.

The projection records the original path offset, orientation and sequence before merging the drawing blocks. It trims identical prefixes and suffixes of each bubble. Sequence indexes the resulting spans and performs a binary search for each displayed base. The display faces the reference. Native coordinates always ascend on the donor, and native DNA is reverse-complemented when needed. Repeated traversals remain separate rows.

- Coordinates in the UI and TSV are one-based and inclusive. An insertion has its own column before the named reference base. Deletions have no donor coordinate.
- A length-changing replacement returns the complete alternative allele and interval for any selected interior base. There is no inferred base-by-base alignment inside it.
- The CpG filter visits distinct single-base substitution positions. Both letters must be known and adjacent in the same orientation on each compared path. The filter is incomplete for complex changes, insertion-only sequence and window edges. A shift involving two neighboring dinucleotides counts once. The view checks the left pair first. Select the neighboring base to inspect the other pair.

## HPRC release 2 data

Only the built-in HPRC v2.1 GRCh38 shortcut offers the donor controls. Mirrors need an HPRC release 2 GenomeHub catalog with GenArk enabled. A sample and phase nominate a candidate. A single full traversal, a matching versioned contig in the expected assembly and an in-bounds interval are required. Check tracks verifies HPRC annotations or signal tracks before offering a new browser tab. It opens the full donor interval. No other session parameters are forwarded.

Load ONT checks the exact UCSC HPRC methylation track, the full sample, phase and contig name in its BigWig header, and the contig length. EG3 reads the lower native coordinate of a confirmed CG pair, which is the cytosine even when the path is reversed. Only one original one-base record with a percentage in the range 0–100 qualifies. Summary values, nearby records and ambiguous results are excluded. Requests are anonymous byte ranges. File uploads and manually entered graph URLs never trigger donor lookups.

For HG00438 at GRCh38 chr6:31,502,001–31,505,200, the changed base is the second letter at each of these four sites. The ONT column identifies the native C on the path that retains or gains CG. Values are displayed to two decimal places at most. The TSV preserves the original numeric value and source URL.

| Substitution on chr6 | GRCh38 | HG00438#1 | HG00438#2 | Native C with signal | ONT 5mC |
| --- | --- | --- | --- | --- | --- |
| 31,502,371 | CG | CA | CG | CM089191.1:31,430,909 | 54.17% |
| 31,503,445 | CA | CG | CA | CM089172.1:31,455,338 | 100% |
| 31,504,024 | CA | CG | CA | CM089172.1:31,455,917 | 71.88% |
| 31,505,169 | CA | CG | CA | CM089172.1:31,457,060 | 92.31% |

Sources include the [HPRC ONT release table](https://github.com/human-pangenomics/hprc_intermediate_assembly/blob/main/data_tables/annotation/methylation/ont_methylation_hprc_r2_v1.0.index.csv) and the UCSC track descriptions for [haplotype 1](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/GCA_018472595.2/contrib/hprc2annot/methylation.html) and [haplotype 2](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/471/515/GCA_018471515.2/contrib/hprc2annot/methylation.html). These tracks have no read counts. Absence of a CpG is distinct from missing evidence and measured zero. These examples demonstrate coordinate matching in one person. They do not establish differential methylation.

## Reproduce

Run the offline test with Node 22 and installed workspace dependencies. It verifies release 1 MICB against the [independent FASTA checksums](https://github.com/twlab/eg-pangenome-demo/blob/main/data/verification.tsv). Give it the v2.1 GRCh38 database and matching index to include release 2. The browser benchmark replays local files with intercepted range requests.

```sh
node scripts/benchmarks/hprc-sequence.mjs
node scripts/benchmarks/hprc-sequence.mjs "$GRAPH" "$IDX"
yarn package:browser
node scripts/benchmarks/hprc.mjs "$GRAPH" "$IDX" eg-browser/dist --preset
```

For an independent signal check, query the original records in each track at the native C in the table. In a zero-based API the first such request is HG00438#2#CM089191.1 from 31430908 up to, but excluding, 31430909. Use Export site after loading ONT for each position. Compare the native C and raw percentage in the TSV against that one-base record. The offline graph test never contacts the track servers.
