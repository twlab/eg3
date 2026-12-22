---
sidebar_position: 1.6
sidebar_label: Yeast and fly examples
description: Open a real genome project or build it from FASTA and GTF. Compare gene orientation in yeast and alternative exons in fruit fly.
---

import useBaseUrl from '@docusaurus/useBaseUrl';
import GenomeExample from '@site/src/components/GenomeExample';

# Explore real genomes from local files

How far apart are two yeast genes? Which fruit fly transcript includes an extra exon? Use the same files and search tools you would use for your own assembly. Both examples include DNA and searchable gene annotations from Ensembl release 115.

**To try it here**, choose **Explore here** under either example. Use **Find gene** to search by ID, **Show 40 bases** to check the DNA and **Reset view** to return to the starting region. Each viewer loads its project only when you open it.

**To use the full [WashU Browser](https://epigenomegateway.wustl.edu/browser/)**, go to **Choose a genome** and select the [yeast or fly project](./pick-genome.md#try-a-project) under **Try a project**. Check that **DNA included** appears and click **Open project**.

**For offline use or a Browser without the example buttons**, download a **Project ZIP** below and keep it intact. Choose **Add custom genome → Open project → Choose project ZIP**, select the saved file and click **Open project**.

**To build it yourself**, download **FASTA + GTF** instead and [follow the steps below](#rebuild). The rebuilt project has the same gene models, search results and reference bases.

## Budding yeast · Measure the gap between two genes

This project includes all 17 sequences of *Saccharomyces cerevisiae* R64-1-1, totaling 12,157,105 bases. It opens on chromosome II at `II:276000-281000`.

<GenomeExample id="yeast-r64-115" />

![The yeast project opens with GAL10 to the left of GAL1 on chromosome II.](./img/yeast-r64-115-view.png)

Choose **Find gene** in the panel or click the coordinates in the full Browser. Search for `YBR020W` and select **GAL1**. Repeat with `YBR019C` for **GAL10**. Note the strand and the two coordinates closest to the gap.

| Gene | Transcript | Interval on II | Strand |
| --- | --- | --- | --- |
| [GAL10](https://pathway.yeastgenome.org/gene?id=YBR019C&orgid=YEAST) | `YBR019C_mRNA` | 276,253–278,352 | − |
| [GAL1](https://www.yeastgenome.org/locus/YBR020W) | `YBR020W_mRNA` | 279,021–280,607 | + |

The two annotated transcripts point away from each other. The Browser counts both endpoints, so the gap spans **668 bases** (`279021 − 278352 − 1`). Enter `II:278353-279020` to isolate the interval.

## Fruit fly · Compare four eyeless transcripts

This smaller example includes all 1,348,131 bases of chromosome **4** from *Drosophila melanogaster* BDGP6.54. Its original coordinates are preserved. The project opens at `4:697000-722000`.

<GenomeExample id="fly-4-115" />

Search for `FBgn0005558` and select [**ey** (eyeless)](https://flybase.org/reports/FBgn0005558.html). The gene ID works even when the search box is waiting for a third character. Hover over each of the four transcripts to compare its exons, then click a transcript to jump to it.

![The ey search result lists four isoforms and previews the nine exons of FBtr0100396.](./img/fly-4-115-search.png)

Compare [`FBtr0089236`](https://flybase.org/reports/FBtr0089236.html) with [`FBtr0100396`](https://flybase.org/reports/FBtr0100396.html). Both span `4:704651-721173`. The first has eight exons. The second has the same eight plus **one 180-base exon** at `4:707492-707671`. Zoom to `4:706900-708100` to see where the extra exon falls. A third isoform starts nearby, so check the transcript IDs when comparing rows.

## Check the DNA

In the panel, choose **Show 40 bases**. In the full Browser, choose **Apps → Fetch Sequence**. Enter the matching interval in **List of regions** and choose **Batch fetch**. Each check reads 40 bases on the forward reference strand, including both endpoints.

| Example | Interval | Expected sequence |
| --- | --- | --- |
| Start of GAL1 | `II:279021-279060` | `ATGACTAAATCTCATTCAGAAGAAGTGATTGTACCTGAGT` |
| Extra exon in ey | `4:707492-707531` | `ACAATGTGATTGCAATGAGAAATTTACCCTGTTTGGGTAC` |

## Rebuild from FASTA and GTF {#rebuild}

1. Extract the **FASTA + GTF** ZIP. On the Browser start page, choose **Add custom genome → FASTA or sizes**.
2. Select the `.fa` and `.gtf` files together. The Browser indexes the FASTA and creates a gene track with coordinate and name indexes on your device.
3. Pick an unused **Assembly ID**. Enter the chromosome, start and end below. If you already opened the prepared project, use a different ID for the rebuild.
4. Check the counts and choose **Save and open**. Repeat the gene searches and DNA check above.

| Example | Chromosome | Start | End | Transcripts | Loci |
| --- | --- | ---: | ---: | ---: | ---: |
| Yeast | `II` | 276000 | 281000 | 7,127 | 7,127 |
| Fly | `4` | 697000 | 722000 | 915 | 684 |

To give a colleague the same view, return to the opening interval and [save a local genome project](./pick-genome.md#genome-project) with **Include local FASTA in the ZIP** checked. For a public collection, [export a GenomeHub](../genomehub.md#export-from-browser).

## Data and reproducibility

The inputs come from the [Ensembl release 115 archive](https://ftp.ensembl.org/pub/release-115/). Coordinates in this guide are one-based and inclusive.

- **Yeast** · R64-1-1 (`GCA_000146045.2`). The [reference FASTA](https://ftp.ensembl.org/pub/release-115/fasta/saccharomyces_cerevisiae/dna/Saccharomyces_cerevisiae.R64-1-1.dna.toplevel.fa.gz) and [SGD annotation](https://ftp.ensembl.org/pub/release-115/gtf/saccharomyces_cerevisiae/Saccharomyces_cerevisiae.R64-1-1.115.gtf.gz) are complete.
- **Fly** · BDGP6.54 (`GCA_000001215.4`). The example retains the `4` record from the [reference FASTA](https://ftp.ensembl.org/pub/release-115/fasta/drosophila_melanogaster/dna/Drosophila_melanogaster.BDGP6.54.dna.toplevel.fa.gz), the header and every row for `4` from the [FlyBase annotation](https://ftp.ensembl.org/pub/release-115/gtf/drosophila_melanogaster/Drosophila_melanogaster.BDGP6.54.115.gtf.gz).

The <a href={useBaseUrl('/downloads/genomes/manifest.json')}>download manifest</a> lists source URLs, SHA-256 checksums and expected results. The [build and validation scripts](https://github.com/twlab/eg3/tree/main/scripts/genome-examples) compare the projects with the original annotations and check all three ways to open each example in the full Browser.
