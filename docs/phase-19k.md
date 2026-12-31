# Haplotype overlays in the HPRC viewer

[Zhuo et al. (2023)](https://doi.org/10.1101/gr.277550.122) describe anchoring multiple secondary assemblies to one reference with GenomeAlign. Figures 3 and 7B demonstrate donor-specific epigenomic tracks, including methylation on an Alu sequence present on CHM13. This implementation keeps the same distinction between a native measurement and its display coordinate. A graph walk also lets the user ask which other indexed haplotypes traverse those particular nodes.

See the [illustrated guide](docs/use-the-browser/apps.md#overlay-methylation-and-genes-on-graph-paths). In the Full browser, use hg38 → Apps → Pangenome → Open at MICB. Only the HPRC v2.1 preset enables these lookups. Uploaded graphs and custom URLs do not trigger them.

## Two related axes

The Epigenome tab and the three optional overlays share the [same native data](phase-19j.md#epigenome). EG3 validates a donor assembly and its track identity before interpreting the signal. The graph window and selected paths determine the lifetime of the profile cache. Once both profiles have loaded, switching between Linear, Tube, Variants, Epigenome and Sequence reuses those profiles. Changing the interval or paths starts a new comparison. A failed read for one track does not assign a score to any other path.

- Epigenome uses the complete native interval and up to three CAT transcripts. Its TSV contains exact native measurements and graph identity.
- The overlay uses the GRCh38 axis. It draws a mapped CpG at the midpoint of the two adjacent mapped bases. A reverse traversal still looks up the forward native C. Gains and losses require known directly comparable pairs. Other pairs stay on the native axis. A boundary link counts only pairs fully within the insertion. The broader native-only count includes pairs spanning junctions.
- The overlay clips transcript bodies and exons to the same one-to-one spans, reversing direction where appropriate. It shows the transcript with greatest visible native overlap that has a projectable body. Unequal replacement interiors and gaps have no inferred correspondence.
- The paired Tube layout places signal strips on opposite sides of the paths. The guides line up by reference position. The horizontal extent of an arc is a drawing convention and cannot serve as a coordinate axis inside a bubble.

## Reproduce the shared-path example

1. Choose **Examples → chr17 shared path**. At GRCh38 chr17:249,489–250,512, the two displayed donor intervals span 950 bases each. Both have 43 observed CpGs. The native coordinates are CM086380.1:185,185–186,134 on HG01496#1 and CM087182.1:166,963–167,912 on NA18522#1.
2. Hover at the pair starting at reference base 250,331. The respective native Cs at 185,953 and 167,731 have ONT percentages of 84.21 and 70.37 in the checked tracks. These are single observations without coverage information in the signal files.
3. In **Walks**, keep the proposed inner interval chr17:249,677–250,493 and click **Count walks**. Oriented nodes 79866671+ and 79866817+ flank it. Removing the common anchor portions leaves 817 reference bases and 743 bases on the selected walk. There are 41 distinct walks on 460 unambiguously spanning sample paths. The two selected haplotypes follow the same walk as each other, shared by 113 paths in total. The node selector reports a separate count.
4. **Export walks** saves anchor IDs, sequences and membership. **Epigenome → Export CpGs** keeps the donor records separate. The counts apply to this graph build. No methylation value is transferred across paths.

The [offline HPRC replay](phase-19j.md#check-the-examples) checks the selected interval, walk and support. Live tracks require a compatible genome catalog and access to UCSC's [HPRC methylation files](https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/GCA_018471515.2/contrib/hprc2annot/methylation.html).
