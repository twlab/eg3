---
sidebar_position: 9
---

# Statistical tracks

## boxplot

A `boxplot` track shows how values in a [bigWig](file-tracks.md#bigwig) file vary across a region. Each box summarizes one window, five pixels wide by default. The box spans the first to third quartile, and the horizontal line marks the median. Hover over a box to see the number of values, quartiles and median.

### Add a boxplot track

To try the example, open **hg38** at `chr7:27080000-27230000`. Copy the URL of the phyloP 100-way conservation scores below.

```text
https://vizhub.wustl.edu/public/hg38/conservation/hg38.phyloP100way.bw
```

1. Open **Tracks → Remote Tracks → Add Tracks**.
2. In **Track type**, choose **boxplot** under **Stats**.
3. Paste the bigWig address into **File URL**. If your data are in [bedGraph](file-tracks.md#bedgraph) format, convert them to bigWig first.
4. Check that **Assembly** is **hg38**. Optionally enter **phyloP 100-way** in **Track label**, then click **Add Track**.

![Remote Tracks with boxplot selected and the hg38 phyloP bigWig URL filled in](./img/stats-tracks-add.png)

The new track appears below the existing tracks. In this view, the MANE gene models help you compare the conservation scores across the HOXA genes.

![Blue boxes and red median lines for phyloP scores beneath the MANE v1.4 gene models on chromosome 7](./img/stats-tracks-boxplot.png)

To use the same track in a [data hub](../datahub/datahub.md), add this entry to the hub's track list.

```json
{
    "type": "boxplot",
    "name": "phyloP 100-way",
    "url": "https://vizhub.wustl.edu/public/hg38/conservation/hg38.phyloP100way.bw"
}
```

### Options

Right-click the track to change its appearance. To make each box wider, increase **Window size (pixels)** and click **Set**. You can also edit **Track label** or **Height (pixels)**, or select **Flip vertically** to reverse the vertical axis.

Use **Box color** for the boxes and **Line color** for the median and whiskers. **Background color** changes the area behind the plot.

![The right-click menu of a boxplot track](./img/stats-tracks-menu.png)
