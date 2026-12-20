---
sidebar_position: 6.5
sidebar_label: Circlet and Chord
description: Explore individual interactions and chromosome pairs, load a Hi-C overview and export a diagram as SVG.
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Circlet and Chord views

Use **Circlet** to see where individual interactions land. Use **Chord** to compare totals for pairs of chromosomes.

Right-click a single [HiC](./file-tracks.md#hic), [longrange](./file-tracks.md#longrange), [longrangecolor](./file-tracks.md#longrangecolor) or [bigInteract](./file-tracks.md#biginteract) track and choose **Circlet view** or **Chord view**. Both views open in the same movable panel. Select **Keep open** to pan or zoom the browser while watching the diagram update.

## Try the hg19 example

1. Download the <a href={useBaseUrl('/downloads/interaction-views/hg19.json')} download="hg19.json">K562 and GM12878 example hub</a>. This small JSON file links to two public datasets.
2. Open **Human hg19** and navigate to `chr12:10500000-16500000`.
3. Choose **Tracks → Remote Tracks → Add Data Hubs**. Drop the JSON on **Upload Hub File**.
4. Right-click **K562 Hi-C (100kb pearson correlation)** and choose **Circlet view**.

![K562 interactions in a 6 Mb region of chromosome 12. Circlet draws the top 500 of 1,273 contacts.](./img/interaction-circlet.png)

**Top links** draws the strongest interactions by absolute score, starting with 500. Red indicates negative scores by default. A `longrangecolor` link uses its supplied color, regardless of sign. Hover over a link for its coordinates and score. Change **Shape** to **Ribbons** to see the anchor widths. **Flank (bp)** widens the drawn anchors for visibility.

**Ring layout** changes where the links are drawn. For example, you can place the same links on a ring of whole chromosomes. The set of contacts stays the same. To change which contacts are included, use **Data range**.

## Choose a data range

| Data range | Contacts included |
| --- | --- |
| **Both anchors in view** | Each end overlaps a displayed region. This is the default. |
| **Either anchor in view** | At least one end overlaps a displayed region. Partners outside the view can appear if the track already loaded them. |
| **Chromosomes in view** | Both ends belong to chromosomes visible in the browser. Uses the Hi-C overview. |
| **Whole genome** | All available chromosome pairs in the Hi-C overview. |

The first two choices reuse the track data, including its resolution and filters. Matching reciprocal rows in a `longrange` or `longrangecolor` file count once. For a `.hic` track, a contact represents a bin pair. A count of bin pairs is different from the number of sequencing reads.

**Hi-C overview.** The last two choices load the file’s coarse, unnormalized whole-genome matrix when available. The first request can transfer several megabytes. The panel reuses the overview until you close it or change tracks. The bin size appears below the diagram. A bin spanning a chromosome boundary is assigned to the chromosome with the largest overlap. Positions are approximate and small chromosomes may be missing. Use one of the first two choices for regional detail.

## Compare chromosomes

Close the K562 panel. Right-click **GM12878 in situ Hi-C**, choose **Chord view** and set **Data range** to **Whole genome**. A regional view on a single chromosome can show just one total.

![GM12878 Chord view with 115,707 bin pairs and a whole-genome bin size of 6,197,000 bp.](./img/interaction-chord.png)

- **Contact count** sizes each ribbon by the number of contacts for that chromosome pair. Contacts from chr1 to chr2 and from chr2 to chr1 contribute to the same ribbon.
- **Total score (magnitude)** adds the signed scores first, then sizes the ribbon by the absolute value of the sum. Opposite signs can cancel. Red marks a negative total.
- **Between chromosomes only** removes contacts within the same chromosome. **Min score** and **Max score** filter individual contacts before totals are calculated.
- Select a chromosome pair in the list to highlight it. Select it again to clear the highlight. The list shows up to 100 pairs. Changing **Top links** in Circlet has no effect on Chord totals.

Choose **Download SVG** to save the current diagram with its track name, assembly, range and counts. The diagrams are available on both [Full and Basic mirrors](../installation.md#basic-builds). They load when you open the panel and require no extra server.
