---
sidebar_position: 1.5
sidebar_label: Custom genome example
description: Build a searchable genome from local FASTA and gene annotations, then compare two isoforms and 75 bases with a prepared project.
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Reproduce a custom genome view

Can you find the exon that one transcript skips? Build a small synthetic genome and compare your result with a prepared project. All sequence and annotation files are in the download. You can run the example in the [WashU Browser](https://epigenomegateway.wustl.edu/browser/) or on a [local mirror](../installation.md).

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/local/eg3-custom-genome-example.zip')} download="eg3-custom-genome-example.zip">Download custom genome example (ZIP)</a>

**Extract the outer ZIP once.** Keep `demo-genes.eg3.zip` inside it intact. The included `README.txt` has the steps and expected results for offline use.

## Build from FASTA and GTF

1. On the start page, choose **Add custom genome → FASTA or sizes**.
2. Select `example.fa` and `example.gtf` together. The Browser builds the FASTA index and a searchable gene track on your device.
3. Choose an unused **Assembly ID** such as `demo-gtf`. Check for two sequences and two transcripts at one locus. Click **Start at DEMO1**.
4. To repeat the checks below after reloading, select **Keep DNA and genes after refresh**. Anyone using this browser profile can reopen the [local copies](./pick-genome.md#remember-local-files). Click **Save and open**.

## Check the result {#check}

Before moving the view, confirm that the top bar shows `ctgA:11-85`. Choose **Apps → Fetch Sequence → Fetch**. The interval includes both endpoints, giving 75 bases.

```text
>ctgA:11-85
gtcaGTTACAGGCTGATTCGACTGATCGTAACGTGCTAACgtcaGTTACAGGCTGATTCGACTGATCGTAACGTG
```

Close the sequence panel. Click the coordinates in the top bar, search for `DEMO1` or its gene ID `DEMO_G1`, and choose the matching gene. Compare the two isoforms before jumping to a transcript.

| Transcript | Exons on ctgA |
| --- | --- |
| `DEMO_T1` | 11–20, **36–47**, 71–85 |
| `DEMO_T2` | 11–20, 71–85 |

The second transcript skips the 12 bases at `ctgA:36-47`.

![Search results showing the middle exon in DEMO_T1 and its absence from DEMO_T2](./img/fasta-genes-search.png)

## Repeat with different inputs

Use the back arrow to return to the start page. Try either route and repeat the [same checks](#check).

- **Use GFF3 and a ready-made index.** Under **Add custom genome → FASTA or sizes**, select `example.fa`, `example.fa.fai` and `example.gff3` together. Use another ID such as `demo-gff3`, then **Start at DEMO1 → Save and open**. The index skips the FASTA scan. The GFF3 and GTF describe the same gene.
- **Open the prepared project.** Choose **Add custom genome → Open project → Choose project ZIP**. Select `demo-genes.eg3.zip`, confirm **DNA included** and click **Open project**.

To try your own round trip, return to `ctgA:11-85`, choose **Share → Save project ZIP**, check **Include local FASTA in the ZIP** and click **Download project ZIP**. [Open the saved project](./pick-genome.md#genome-project) in another browser profile and compare the sequence and both transcripts.

## Try real data

[Open the complete budding yeast reference or fruit fly chromosome 4](./real-genomes.md). Compare two genes on opposite strands or identify an extra exon in one of four fly transcripts. Each example includes an intact project ZIP and a separate FASTA and GTF download.

## Measure larger files

The [benchmark instructions](https://github.com/twlab/eg3/tree/main/scripts/benchmarks) show how to generate larger synthetic files on your computer and time each step, from preparing the FASTA to finding both isoforms. You can also use **Download individual files → Download .fai** after the first scan and select that index together with the unchanged FASTA next time.
