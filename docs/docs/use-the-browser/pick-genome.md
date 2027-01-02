---
sidebar_position: 1
---

import useBaseUrl from '@docusaurus/useBaseUrl';
import dnaProject from './img/demo-genes.eg3.zip';
import exampleProject from './img/example.eg3.zip';

# Pick a genome

When you open the Browser without a link to a particular view, the start page offers three tabs.

- **Choose a genome** lists the available genomes and lets you [try a project](#try-a-project).
- **Add custom genome** lets you [open your FASTA and gene annotations together](#fasta-genes), [open a genome project](#genome-project) and group genomes into collections.
- **Load a session** opens a [downloaded session JSON](manage-sessions.md#load-a-session) or [restores a session backup ZIP](manage-sessions.md#restore-on-this-or-another-device).

In the top bar, **Open 2022 browser** opens the previous version in a new tab. Use the theme switch for dark mode and **Previous sessions** to find local sessions. If signed in, choose **My sessions → On this device** for local sessions or **Online** for your [saved online views](manage-sessions.md#where-is-my-session).

![Choose a genome with the yeast and fly examples above the species cards](./img/pick-genome-start.png)

## Choose a genome

Each card is one species. Click an assembly name in a card, for example `hg38` in the **Human** card, to open that genome. The Browser opens at the genome's default region with its default tracks (for `hg38`: the ruler, gene annotation tracks and RepeatMasker).

Search by common name, scientific name when provided, or assembly ID. The search looks across site GenomeHubs and the personal collections you selected. Clear the search to return to your selected collections. For large lists, choose **Show more genomes** or **Show more assemblies** to browse additional results.

Here, typing `mm` finds mouse assemblies.

![Searching for a genome](./img/pick-genome-search.png)

:::tip
You can also open a genome directly with a link, for example `?genome=hg38`. See [URL parameters](../url-params.md).
:::

### Try a project

On **Choose a genome**, clear the search box to see **Try a project**. Select **Budding yeast · GAL1** for the complete yeast reference or **Fruit fly chr4 · ey** for chromosome 4 only. The Browser downloads just the selected ZIP from the guide. No sign-in is needed.

Review the assembly ID, opening coordinates, DNA and gene track. Close the dialog to leave your collections unchanged. Choose **Open project** to save the assembly definition in **Example projects** on this device and open a new session. If the ID belongs to a different assembly, enter an unused ID.

![Budding yeast project review showing 17 sequences, the opening region, included DNA and the searchable SGD track](./img/pick-genome-example.png)

Click the coordinates and search for `YBR020W` (GAL1) or `FBgn0005558` (ey). The [walkthrough](./real-genomes.md) shows how to measure the gap between yeast genes or find an extra exon in a fly transcript.

To reopen the example with its DNA and annotations, select it again. For offline use, download a **Project ZIP** from the [walkthrough](./real-genomes.md) while connected and [open the ZIP](#genome-project) from your computer.

## Genome collections

Genomes are grouped in collections. The button at the left of the search box shows the current collection; click it to see the others. The Browser comes with two collections:

- **Tree of Life**: the reference genomes of about 30 species, from human to virus (the default).
- **Pedigree T2T**: the maternal and paternal telomere-to-telomere assemblies of the human individuals PAN010, PAN011, PAN027 and PAN028.

![The collection menu](./img/pick-genome-collections.png)

Click a collection in the menu to add it to the page, and click it again to remove it. When several collections are shown, the button reads, for example, **2 Collections**, and each collection is a section that you open or close by clicking its name. The number after the name is the number of species in it. The Browser remembers which collections you chose.

Site maintainers can [publish additional GenomeHubs](../installation.md#add-a-genomehub-or-a-new-assembly). This demonstration mirror uses a [GenArk pilot hub](../genomehub.md#genark). Searching for `Loxodonta` finds the African savanna elephant even while Tree of Life is selected. Choose `GCA_030020305.1` to open the assembly. On a site that lists it, a link ending in `?genome=GCA_030020305.1` opens the same genome.

![Searching across GenomeHubs on a demonstration mirror](./img/pick-genome-hubs.png)

**Create New Collection** at the bottom of the menu opens the **Add custom genome** tab, where you can make your own collection (see below).

## Explore UCSC GenArk {#explore-genark}

On sites that enable **Explore UCSC GenArk**, use this button next to the search box to look beyond the site collections. You can also open the picker by clicking the current assembly in the top bar. Your search text carries over when you switch between the directory and **Collections**.

1. Enter a common name, scientific name, assembly name or versioned accession. Try `giant panda`.
2. Choose **Mammals** in **All groups** to narrow the results. **Legacy** marks a version that UCSC lists as superseded.
3. Select the row with the version you need. For example, `GCF_002007445.2` opens the Jingjing v3 assembly. A link ending in `?genome=GCF_002007445.2` opens the same accession on another site with this feature enabled.

![Giant panda results filtered to Mammals, with one current assembly and four legacy versions](./img/genark-directory.png)

The GenArk collection on the WashU sites lists 100 curated assemblies. **Explore UCSC GenArk** searches the full [UCSC directory](https://hgdownload.soe.ucsc.edu/hubs/), including the curated entries. The number above the results reflects the current search and filters. Opening the directory downloads its list once per page. Subsequent searches and filters run locally. When you pick a genome, the Browser uses the site's own definition if available. Otherwise it reads that assembly's metadata from UCSC and opens one supported gene track when available. Gene search depends on the track's indexes.

If UCSC is unreachable or an assembly is incompatible, try **Retry** or return to **Collections**. A direct link or saved session for a directory-only assembly requires continued access to that accession. For a stable collection with your own tracks, see [publishing GenArk assemblies](../genomehub.md#genark).

## HPRC Pangenome {#hprc}

Search **Collections** for `HG00438` or choose **HPRC Pangenome** in the collection menu. On [sites that enable it](../genomehub.md#hprc), you can also search by population code, for example `CHS`, or by a versioned assembly accession.

![HG00438 with two UCSC assembly links, a reference selector and the available HPRC epigenome tracks](./img/hprc-pangenome.png)

**To explore a single assembly**, choose **Hap 1** or **Hap 2**. Each opens a different [UCSC HPRC assembly](https://hgdownload.soe.ucsc.edu/hubs/HPRC/index.html) in its own coordinates. Look for CAT genes and ONT methylation in the initial view and Liftoff genes under **Tracks → Annotation Tracks → Genes** where available. These gene tracks support display. Gene search requires a suitable index.

**To compare both haplotypes at a shared locus**, choose **Compare epigenomes**.

1. Pick **hg38** or **CHM13 v2.0**. Starting from the same reference in the top bar keeps the current single-region position. Changing references opens the new reference's default position.
2. Review the available [HPRC Epigenome Portal](https://epigenome.humanpangenome.org/?tab=sample) tracks. CAT2 genes and one methylation assay are selected when available. You can also select Kinnex expression, Fiber-seq accessibility, the other methylation assay or reference Hi-C. Availability can vary by sample and haplotype. If the portal lists files that are missing from the sample folder, the picker omits those tracks.
3. Choose **Open comparison**. This starts a new browser session with both alignments and the selected tracks. The count on the button includes the alignments and excludes the reference ruler and gene track.

In this hg38 example, each alignment sits above its own CAT2 genes and ONT methylation signal. Follow a gene such as `HOXA5` down the window to compare the two haplotypes at the same reference position.

![HG00438 haplotypes aligned to the HOXA locus on hg38, with CAT2 genes and ONT methylation below each alignment](./img/hprc-hg38-comparison.png)

Hap 1 and Hap 2 follow the release labels. Avoid inferring parental origin from the numbers. A position on an individual assembly can differ from the corresponding position on hg38 or CHM13. The comparison uses the portal's alignments to place each haplotype's tracks.

## Add a custom genome

Open **Add custom genome** on the start page. The Browser saves your assembly on this device. You can use **My genomes** for your first collection, choose an existing collection or click **New collection** to name one.

### Open a FASTA with searchable genes {#fasta-genes}

[Download the worked example](./custom-genome-example.md) to try the same assembly with GTF, GFF3 or a saved project and check the sequence and both isoforms. For real annotations, [compare yeast genes or fly transcripts](./real-genomes.md).

1. Choose **Add custom genome → FASTA or sizes**. Drop your local FASTA and one GTF or GFF3 together, in either order. Or click **Example FASTA + genes** to try a small synthetic assembly without downloading anything.
2. Check the **Assembly ID**, transcript count and **Track label**. Use an unused ID and give the track a descriptive label, such as `Example genes`.
3. Choose **Start at DEMO1** to open at the first matching transcript in the example, or enter your own opening region.
4. To reopen these files automatically, check **Keep DNA and genes after refresh**. This is off by default. [Copies](#remember-local-files) stay on this device, share a 256 MiB limit per session and are available to anyone using this browser profile. Click **Save and open**.

![A FASTA paired with a GFF3 containing two transcripts, with the option to start at DEMO1](./img/fasta-genes-builder.png)

5. Click the coordinates in the top bar. Search for a gene symbol (`DEMO1`), gene ID (`DEMO_G1`) or transcript ID (`DEMO_T2`). Choose the gene to compare its two isoforms, then select a transcript to jump to it.

![The example gene ID returns two DEMO1 isoforms alongside the reference DNA](./img/fasta-genes-search.png)

**Try your own files.** Include the [FASTA indexes](#local-fasta) if you already have them. A plain local FASTA can be indexed on this device. For a hosted reference, chromosome sizes or a FASTA index alone, click **Choose GTF or GFF3** after loading the assembly information. Both plain and gzip-compressed annotations work. For additional gene tracks, use **Tracks → [Build Gene Track](../tracks/searchable-refbed.md#builder)** after opening.

The Browser builds the track and its search index locally. Check warnings about unmatched contigs. If the annotation fails validation, **Change annotation** or remove it with **×**. The Browser keeps your FASTA index and opening region. Matching names and coordinates alone cannot confirm the assembly version.

**Keep your results.** Before opening, expand **Download individual files** for the assembly definition (**Download JSON**), the refBed and both indexes (**Track ZIP**) or a newly built FASTA index (**Download .fai**). After opening, choose **Share → [Save project ZIP](#genome-project)** to keep the assembly, searchable genes and optional DNA together.

**Example files** · <a href={useBaseUrl('/downloads/local/example.fa')} download="example.fa">FASTA</a> · Choose either <a href={useBaseUrl('/downloads/local/example.gff3')} download="example.gff3">GFF3</a> or <a href={useBaseUrl('/downloads/local/example.gtf')} download="example.gtf">GTF</a>. Both annotations describe the same two transcripts on `ctgA`.

### Build from chromosome sizes or a FASTA index

1. Under **FASTA or sizes**, click **Example sizes** to start with three chromosomes. For your own assembly, [drop a plain FASTA](#auto-fasta) to see DNA, or choose a chromosome sizes file or a five-column FASTA index (`.fai`) for coordinates alone. The Browser saves the sequence names and lengths.
2. Check the sequence count and **Assembly ID**. Choose a new ID for each local assembly. The builder prevents overwriting an existing ID.
3. Choose the chromosome or contig and the **Start** and **End** of the opening region. Positions start at 1 and include both ends. The initial view covers the first 100,000 bases or the entire sequence if shorter.
4. To keep the assembly definition, click **Download JSON** (under **Download individual files** when available). Click **Save and open** to see the ruler.

![Three example chromosomes ready to open at chr1 bases 1 to 100,000](./img/pick-genome-builder.png)

To enter sizes by hand, click **Paste sizes**, enter one unique sequence name and length per line, then click **Read sizes**. For example, try these two contigs.

```text
contig-42  10000
contig-43  25000
```

**Add a track.** The ruler defines where data belong. DNA sequence and gene annotations need separate data sources. Use the exact sequence names from your assembly in your tracks. For **Example sizes**, leave the opening region at `chr1:1-100000` and download <a href={useBaseUrl('/downloads/local/assembly-example.bedgraph')} download="assembly-example.bedgraph">this synthetic signal</a>. Open **Tracks → [Local Text Tracks](../tracks/text-tracks.md#add-a-text-track)**, choose **bedGraph**, select the file and click **Add Track**. The tallest bar sits between 40 kb and 50 kb. The assembly stays available after refresh. You can also [remember local tracks](#remember-local-files).

**Try gene search.** Open **Tracks → [Build Gene Track](../tracks/searchable-refbed.md#builder)** and choose **Try an example → Build track → Add to browser**. Click the coordinates, search for `DEMO1` and compare the two isoforms. You can also supply your own GTF or GFF3.

### View a FASTA reference {#local-fasta}

For a local reference, choose the files below. Even a human-sized FASTA can stay in one file. The **32 MiB limit applies to each index or chromosome sizes file**. Once the index is ready, the Browser reads small sections of DNA as you move around the genome.

| Local reference | Files to select together |
| --- | --- |
| Plain FASTA without an index | `reference.fa` alone |
| Plain FASTA with an index | `reference.fa` and `reference.fa.fai` |
| BGZF-compressed FASTA | `reference.fa.gz`, `reference.fa.gz.fai` and `reference.fa.gz.gzi` |

[Hosted references](#remote-fasta) need an existing index. The Browser never scans an entire remote FASTA to build one.

#### Build an index on your device {#auto-fasta}

1. Download <a href={useBaseUrl('/downloads/local/example.fa')} download="example.fa">example.fa</a> or use your own uncompressed DNA FASTA.
2. Open **Add custom genome → FASTA or sizes** and drop the FASTA alone. A background worker reads the file in 4 MiB chunks on your device. No upload or account is required. For large files, you can watch the progress or click **Cancel** to stop.

![Progress and Cancel while the Browser indexes a 2.92 GiB synthetic FASTA](./img/local-fasta-progress.png)

3. Choose **Download individual files → Download .fai** to keep the index beside your FASTA. This step is optional. For the example you can also download the <a href={useBaseUrl('/downloads/local/example.fa.fai')} download="example.fa.fai">matching example.fa.fai</a>.
4. Choose an unused **Assembly ID**. For the example, keep **ctgA**, set **End** to **40** and click **Save and open**.

![The Browser has indexed example.fa and offers the matching .fai for download](./img/local-fasta-builder.png)

Zoom in until the individual letters appear. The example begins with `ACGTGCTAACgtca`. Lowercase bases stay lowercase.

![The navigator and ruler showing the first 40 bases of ctgA](./img/local-fasta-ruler.png)

**Skip the next scan.** Select the unchanged FASTA and its `.fai` together. If you opened the index first in the builder, click **Choose FASTA** to add the sequence. Genome JSON contains no local files. To reopen the reference, [remember local files](#remember-local-files), reconnect in **Apps → [Fetch Sequence](apps.md#local-reference-for-a-custom-genome)** or reopen a [project ZIP with DNA](#genome-project).

#### Prepare your own files

Give each sequence a unique name after `>`. The name ends at the first space or tab. Use nucleotide letters without spaces or numbers. Within each sequence keep the same number of bases per line and the same line endings (LF or CRLF). The last line may be shorter. See the [FASTA index format](https://www.htslib.org/doc/faidx.html).

You can also prepare the index for a plain FASTA with [samtools faidx](https://www.htslib.org/doc/samtools-faidx.html).

```sh
samtools faidx reference.fa
```

For a compressed reference, use [bgzip](https://www.htslib.org/doc/bgzip.html) so the Browser can decompress individual blocks. An ordinary gzip file cannot be used for this. Start from an uncompressed FASTA and run these commands in a new directory.

```sh
bgzip -c reference.fa > reference.fa.gz
samtools faidx reference.fa.gz
```

Keep the resulting `.fa.gz`, `.fa.gz.fai` and `.fa.gz.gzi` together. The `.fai` maps positions to the original sequence and the `.gzi` locates compressed blocks. Regenerate the indexes after editing, rewrapping or recompressing. The Browser checks the index and samples the reference as it opens, then checks additional sequence headers as you browse. A matching index cannot verify every base.

**Try a compressed example.** Download <a href={useBaseUrl('/downloads/local/example-bgzf.fa.gz')} download="example-bgzf.fa.gz">example-bgzf.fa.gz</a>, <a href={useBaseUrl('/downloads/local/example-bgzf.fa.gz.fai')} download="example-bgzf.fa.gz.fai">its .fai</a> and <a href={useBaseUrl('/downloads/local/example-bgzf.fa.gz.gzi')} download="example-bgzf.fa.gz.gzi">its .gzi</a>. Keep the FASTA compressed. Choose all three in **FASTA or sizes** and open `ctgA:64168-64207`. These 40 bases span two blocks and should read `GTAGCCTTAGCTCATTACGTGCTAACGTCAGTTACAGGCT`.

#### Connect a FASTA by URL {#remote-fasta}

1. Open **Add custom genome → FASTA or sizes → From URL**. Enter an HTTPS address or a public S3 path such as `s3://your-bucket/genomes/reference.fa.gz`.
2. The Browser appends `.fai` to the file path. For `.gz`, `.bgz` and `.bgzf` it also appends `.gzi`. Open **Custom index URLs** for other locations or to supply a block index for a file without a compressed extension. A signed query applies only to its own file. Supply a separate signed URL for each private index.
3. Click **Read index**, choose an assembly ID and region, then click **Save and open**. The Browser checks the reference before saving. To use an existing assembly, go to **Apps → [Fetch Sequence](apps.md#fetch-sequence) → Use URL** and click **Connect reference** instead.

![Entering a FASTA URL with optional index locations](./img/local-fasta-url.png)

**Server setup.** Allow [cross-origin requests](../tracks/file-tracks.md#configure-your-web-server-to-enable-cors) for the FASTA and its indexes. The FASTA must support byte ranges, return HTTP 206 and expose `Content-Range` to the Browser. Include `Content-Range` in the S3 CORS rule's `ExposeHeaders` or set `Access-Control-Expose-Headers: Content-Range, ETag` on your web server. Serve the stored bytes directly, without HTTP compression, even for BGZF. If the server returns the entire file instead of a range, the Browser stops the request.

#### Remember a public FASTA {#remember-fasta}

**Remember this public FASTA** is off by default. After **Read index**, expand the host name to review the FASTA and index links. Check the box only if anyone with the links may read those files.

- **Save and open** remembers the reference on this device. Refreshing or opening the assembly again reconnects to the host. If the host is unavailable, you can still browse tracks and retry later.
- **Download JSON** includes the links in the assembly definition when the box is checked. Anyone receiving the file can read those addresses. The sequence and index files stay on their host.
- For an existing custom assembly, go to **Apps → [Fetch Sequence](apps.md#fetch-sequence) → Use URL**, enter the address, check **Remember this public FASTA** and click **Connect reference**.

![Reviewing the public FASTA and index addresses before saving an assembly or downloading JSON](./img/remember-fasta.png)

Use HTTPS links with a public host name or public S3 paths. The Browser excludes links with credentials, query strings, fragments or local host names from this option. It cannot tell whether a path itself contains a secret. Keep private paths and signed links temporary.

#### Reconnect or replace a reference

For a temporary URL or a local file you have not [remembered](#remember-local-files), reconnect after a refresh in **Apps → [Fetch Sequence](apps.md#fetch-sequence)**. Select **Choose FASTA** for local files or **Use URL** for a hosted reference. All sequence names and lengths must match the assembly. Use **Replace files** or reconnect a URL to pick up changed data at the same location.

**Detach** disconnects the current reference until you reconnect or refresh. **Forget saved link** removes the link from the assembly on this device. Copies you already downloaded keep their links. Temporary URLs stay out of assembly JSON and project ZIPs. Both [project ZIPs](#genome-project) and [GenomeHub exports](../genomehub.md#export-from-browser) can include a local FASTA when you explicitly select it. Exported figures can show the bases visible on screen.

### Remember local files in a session {#remember-local-files}

By default, the standalone Browser keeps the track rows and settings and asks you to choose local files again after a refresh. When [opening a FASTA with genes](#fasta-genes), you can opt in to copying the FASTA, the generated gene track and their indexes. Check the label to see what fits. For example, **Keep genes after refresh** saves only the gene files if the FASTA is too large.

To change that choice or remember other files after opening, use **Tracks → Remember Local Files**.

1. Open your files. To try it with sample data, [open the example FASTA and genes](#fasta-genes).
2. Go to **Tracks → Remember Local Files**. Check **Reference DNA**, the tracks you want, or both. Each selection includes its indexes.
3. Leave small files as **Copy**. If your browser offers **Link original**, you can choose the same file again for read-only access. For a large genome, link the FASTA and copy its small index. Keep generated files as copies.
4. Click **Remember selected**. Wait for **Saved on this device** before refreshing. Return to the same session to see the tracks and search its indexed genes.

![Remember Local Files with the FASTA, its index and a searchable gene track selected](./img/remember-local-files.png)

**Copies** share a 256 MiB limit per session and need enough free space in your browser. A copy stays at the version you saved. **Links** leave the data on disk and require a supported browser and a secure site. If the file name, size or modification date changes, the Browser asks for the matching files again. Always rebuild indexes after updating the data.

**If a file is unavailable**, click **Reconnect** to grant read access again when offered. Otherwise, use **[Choose files in the original track row](../tracks/local-tracks.md#reopen-files-after-a-refresh)** or **Apps → [Fetch Sequence](apps.md#local-reference-for-a-custom-genome) → Choose FASTA** for DNA. Update **Remember Local Files** to keep the replacement. A remembered local reference takes priority over the assembly’s saved public FASTA for this session.

![The disconnected gene track offers to reopen its original annotation or all three indexed files](./img/reconnect-local-genes.png)

**Privacy and backups.** This works on the same site and browser profile. Anyone using that profile can reopen the files. Copies and file permissions stay out of shared links, online sessions and [downloaded session backups](manage-sessions.md#back-up-and-restore-local-sessions). Uncheck a group and save the remaining selection, or click **Forget all**. Files already open stay available until refresh. Deleting the local session also removes its saved files. Keep the originals or a [project ZIP](#genome-project) because clearing site data can erase saved copies.

### Save and open a genome project {#genome-project}

**Local project** creates a ZIP for reopening on a device. To publish a custom assembly on S3 or a web server, choose **[GenomeHub](../genomehub.md#export-from-browser)** and extract the resulting ZIP for hosting.

A project ZIP keeps a custom assembly and its searchable gene tracks together. You can include a small local FASTA so a colleague can search genes and read DNA without a reference server. The Browser creates and opens the ZIP on your device.

**Try a project with DNA**

1. <a href={dnaProject} download="demo-genes.eg3.zip">Download the demo project with DNA</a>. Keep the ZIP intact. To try a project with two gene tracks and no DNA, <a href={exampleProject} download="example.eg3.zip">download the genes-only example</a>.
2. Choose **Add custom genome → Open project → Choose project ZIP** and select the file. Review the assembly ID, opening region and tracks. **DNA included** means the Browser will read the reference from the ZIP.
3. Click **Open project**. The DNA demo opens at `ctgA:11-85`. Click **Apps → [Fetch Sequence](apps.md#fetch-sequence) → Fetch** to read the 75 bases. Click the coordinates in the top bar and search for `DEMO1` to compare its two isoforms.

![Opening the DNA demo with two sequences and one searchable gene track](./img/open-genome-project.png)

**Keep the ZIP.** Reopen it to restore the local tracks, gene search and any bundled DNA. To reopen them automatically in this session, [remember local files](#remember-local-files).

**Save your own project**

1. [Open a FASTA with genes](#fasta-genes), [build a gene track](../tracks/searchable-refbed.md#builder) on a custom assembly or add a local refBed with its `.tbi` and `.names.tsv.gz` indexes in [Local Tracks](../tracks/local-tracks.md).
2. Go to the region you want to share. Choose **Share → Save project ZIP** or **Tracks → Save Genome Project → Local project** and select 1–100 searchable local gene tracks. If the Share shortcut is missing, check that a searchable local gene track is connected.
3. To include the connected local reference, check **Include local FASTA in the ZIP**. It starts unchecked. **Anyone with this ZIP can read the entire FASTA, including its headers**, even if you are viewing just one gene. The Browser also includes the `.fai` and, for BGZF, the `.gzi`.
4. Click **Download project ZIP**. All files together, including indexes and project settings, must fit within **256 MiB**. For a large reference, save the genes and [reconnect the FASTA](#local-fasta) separately.

![Save Genome Project with the optional local FASTA selected and the combined data size](./img/save-genome-project.png)

The project preserves chromosome names, lengths and bands, the selected tracks with both indexes, labels, flip settings and common color and height options. It opens at the current single interval or the assembly’s default region. Remote tracks, other track types, session data and user settings stay out of the ZIP.

**Existing assemblies and public links**

- Reuse an assembly ID only when the chromosome names, lengths and order match. A bundled FASTA takes precedence for this session. A previously saved public reference stays unchanged and reconnects after a refresh unless you remember local DNA for this session. Enter a new ID for a separate copy.
- To share a [saved public reference](#remember-fasta), select **Include public FASTA links in the ZIP**. This includes the addresses only. If a local FASTA is also connected, both choices start unchecked and you can select one. Otherwise the saved links are selected by default.
- When opening a project with links under a new ID, review the addresses before checking **Save and connect the public FASTA**. Leave this unchecked to open offline. With an existing ID, the Browser keeps that assembly’s saved reference.

Projects with bundled DNA use format version 2. For someone using a Browser that only opens version 1, leave **Include local FASTA in the ZIP** unchecked.

### Import JSON

If a colleague sent you a [GenomeHub Browser link](../genomehub.md#open-hosted-assembly), follow it to review the assembly directly. Use the steps below for a JSON file on your device.

Choose **Import JSON** and drop a genome definition onto the box, or click to select a file. You can use a definition from **Download JSON** on another device. **Importing a matching local ID replaces its definition.** To keep both versions, give the incoming genome a different ID first.

![Import a genome definition into My genomes](./img/pick-genome-custom-upload.png)

If the file contains public FASTA links, select which references to remember and click **Import genome** or **Import genomes**. Each checkbox starts unchecked. Importing the definition makes no FASTA requests. A selected reference connects when you open its assembly.

The importer flags unused fields and explains validation errors. To see all the assemblies saved on this device, choose **Manage genomes**.

### Edit a saved assembly {#manage-genomes}

Choose **Add custom genome → Manage genomes** on the start page. You can open the manager from any of the four tabs. If you are viewing tracks, use the back arrow in the top bar to return to the start page. You can reopen that view under **Previous sessions**.

1. Search by display name or assembly ID. Click **Edit** next to the genome.
2. Change the **Display name** or **Opening region**. Enter a range within one sequence, such as `ctgA:1-100`. Coordinates start at 1 and include both ends.
3. Click **Save changes**, then **Open** to start a new session with those defaults. Your collections use the new name. Existing sessions keep their tracks, position and remembered files.

![Managing a saved genome by display name or assembly ID](./img/manage-genomes.png)

The assembly ID and sequence lengths stay fixed. If you have a different assembly version with changed sequences, create a new ID. The download icon saves the definition as JSON, including any saved public links. To back up local files too, [save a project ZIP](#genome-project). Removing a genome deletes its definition and collection shortcuts on this device. You will need the matching definition to reopen sessions that used it.

#### Update hosted gene annotations

In **Edit genome**, use **Add refBed** to add a hosted track or **Edit** beside a gene track to change its files. Use a public HTTPS address for the compressed [refBed and its indexes](../tracks/searchable-refbed.md#remote). Keep all three files from the same release.

![Editing the display name, opening region, refBed track and automatic index locations](./img/edit-genome.png)

- **Open by default** displays the track in new sessions. Clear it to keep the track available under **Annotation Tracks**.
- **Enable gene search** uses the gene name index. If the filenames follow the usual convention, leave the index fields blank. For `genes.refbed.gz`, the Browser uses `genes.refbed.gz.tbi` and `genes.refbed.gz.names.tsv.gz`. Enter custom index addresses if the files live elsewhere.
- **Remove** takes the entry out of the saved definition when you save. Use **Undo** before saving to restore it. Other track formats and ambiguous entries remain unchanged.

Editing checks address formats locally. Open a fresh session and search for a known gene to check that the host serves the updated files. The editor changes the copy on this device. Your published GenomeHub stays as it was.

For a GTF or GFF3 on your computer, [replace a local gene track](../tracks/searchable-refbed.md#replace-local) in the session that uses it.

### The genome file

The file contains one genome object, or an array of them. Each genome needs:

- `id`: a unique identifier.
- `chromosomes`: an array of chromosomes, each with a `name` and a `length`.
- `defaultRegion`: the region shown when the genome is opened, for example `chr7:26733027-26803027`.

Sequence names can be accessions such as `NC_045512.2` or contigs such as `HG002#1#contig-42`. Use the exact name in `defaultRegion`, without adding a `chr` prefix. Each name must be unique and free of spaces and colons.

Optional fields include `name`, `displayName`, `cytobands`, `defaultTracks`, `annotationTracks`, `publicHubList` and `twoBitURL`. Use `displayName` for a local label while keeping the original `name` used by tracks. If you supply `cytobands`, use a declared sequence name as the key and as each band's `chrom`. Each interval must satisfy `0 ≤ chromStart < chromEnd ≤ length`.

To add a public reference to a custom genome, include a `publicFasta` object alongside `defaultRegion`. For example, replace the sample paths below with your own. Supply `fai` and `gzi` only for [custom index locations](#remote-fasta). Omit `gzi` for an uncompressed FASTA.

```json
{
  "publicFasta": {
    "url": "https://example.org/genomes/reference.fa.gz",
    "fai": "https://example.org/indexes/reference.fa.gz.fai",
    "gzi": "https://example.org/indexes/reference.fa.gz.gzi"
  }
}
```

This small example opens a single contig with one band.

```json
{
  "name": "Example assembly",
  "id": "example-assembly",
  "defaultRegion": "contig-42:1-5000",
  "chromosomes": [{ "name": "contig-42", "length": 10000 }],
  "cytobands": {
    "contig-42": [
      { "chrom": "contig-42", "chromStart": 0, "chromEnd": 10000, "name": "A", "gieStain": "gneg" }
    ]
  },
  "defaultTracks": [{ "type": "ruler", "name": "Ruler" }]
}
```

Click **View Schema** in the tab to see every field, or **download an example JSON file**. To publish an assembly for everyone on a site, see the [GenomeHub guide](../genomehub.md).

### Add existing genomes to a collection

A collection can mix your custom genomes with genomes the Browser already has. Choose **Add existing genome**, search for a species such as Human, then click the assemblies you want to add, for example `hg38` and `hg19`.

![Adding existing genomes to a collection](./img/pick-genome-custom-existing.png)

Click the collection name to switch collections. In that menu, point at a collection and click **×** to delete it. Click the number next to the collection name to show or hide its list of genomes. In that list, click the **×** in a tag to take a genome out of the collection, or **Clear all** to empty the collection.

### Open a genome from your collection

Click **View Genomes**. The **Choose a genome** tab opens with your collection selected. Click an assembly to open it, as for any other genome. For a custom genome, the assembly is listed under its `id`.

![A custom collection next to Tree of Life](./img/pick-genome-collections-mixed.png)

## Switch to another genome

Once a genome is open, its name is shown at the left of the top bar (for example **Human/hg38**). Click it to open a smaller genome picker with the same collection button and search box, and click an assembly to open it.

![The genome picker in the top bar](./img/pick-genome-switch.png)

Opening a genome starts a new session. Your previous view is kept in **Previous sessions**; see [Manage sessions](manage-sessions.md). The back button (the arrow at the far left of the top bar) and the Browser logo take you back to the start page.
