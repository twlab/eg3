---
sidebar_position: 2.5
sidebar_label: Searchable refBed
description: Search gene annotations by symbol or ID, try GENCODE v50 on hg38, and build a searchable refBed track from GTF, GFF3 or existing refBed files.
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Searchable refBed tracks

With a searchable **refBed** track, you can find a gene by symbol or ID, compare its transcripts and jump to an isoform. Read the annotation from local files or a web address. A publisher can host them on S3 or an HTTPS server without running a gene database.

## Build a searchable track in the Browser {#builder}

**Starting with a new assembly?** [Open the FASTA and one GTF or GFF3 together](../use-the-browser/pick-genome.md#fasta-genes) to see the DNA and search for genes immediately. Choose **Example FASTA + genes** to try two isoforms of `DEMO1`.

**Adding another track?** Open the assembly used for your annotation. You can also [create an example genome](../use-the-browser/pick-genome.md#build-from-chromosome-sizes-or-a-fasta-index) and try this with no files of your own. Conversion and searches on the local track run in your browser. You don’t need an account or a server.

1. Open **Tracks → Build Gene Track**. Drop a GTF or GFF3 file onto the panel, or click **Try an example**. Both plain text and gzip files work.
2. Click **Build track**. Check the counts and the first transcript preview. You can change **Track label** before adding it.
3. Click **Download ZIP** to keep a copy. Click **Add to browser** to display the track now.

![Build Gene Track showing two example transcripts, a preview, Download ZIP and Add to browser](./img/build-genes.png)

4. Click the coordinates in the top bar to open **Find a region**. Under **Gene search**, choose the track you just added. For the example, type `DEMO1`, `DEMO_G1` or `DEMO_T2`. Click the result to compare the two isoforms. Click a transcript to jump to it.

![The local Example genes tab shows both DEMO1 transcripts and the middle exon present only in DEMO_T1](./img/local-gene-search.png)

The example is synthetic. It scales to the first sequence with at least 1,000 bases. On the example assembly it spans `chr1:10001-85000`. You can inspect the same two transcripts as a <a href={useBaseUrl('/downloads/local/example-genes.gtf')} download="example-genes.gtf">GTF file</a> or a <a href={useBaseUrl('/downloads/local/example-genes.gff3')} download="example-genes.gff3">GFF3 file</a>.

### Replace a local gene track {#replace-local}

Use this when a new GTF or GFF3 describes the same assembly and you want to keep a track’s position, color, height and orientation.

1. Open the session with your existing searchable local refBed. If the row says **Local file disconnected**, reconnect the files first.
2. In **Tracks → Build Gene Track**, choose the updated annotation, click **Build track** and check the preview.
3. Under **Track destination**, select the row to replace. Check the row number if two tracks have the same name. To compare releases side by side, keep **Add as a new track** selected.
4. Review the label and click **Replace track**. The Browser replaces the data file and both indexes together. Search for an updated gene to verify the result. You can use **Undo** to restore the prior track.

![Choosing an existing local gene track as the destination of a new build](./img/replace-genes.png)

To reopen the new files automatically, choose **Tracks → [Remember Local Files](../use-the-browser/pick-genome.md#remember-local-files)**, select the replacement and uncheck the old copy if it is listed. Click **Remember selected**. Otherwise, save a new ZIP before refreshing. The existing ZIP and your original files stay unchanged.

To update hosted refBed links for a custom assembly, use [Manage genomes](../use-the-browser/pick-genome.md#manage-genomes).

### Reopen or share the track

**With a custom assembly**, click **Add to browser** and then **Tracks → Save Genome Project** to [save the assembly and its searchable tracks together](../use-the-browser/pick-genome.md#genome-project). Check **Include local FASTA in the ZIP** to take a small reference and its indexes with the genes. Open the intact project ZIP from **Add custom genome → Open project**. To host the assembly and selected tracks together, [export a GenomeHub](../genomehub.md#export-from-browser).

**For a single track**, use **Download ZIP** in **Build Gene Track**. Extract the track ZIP once and leave its contents compressed. After refreshing, click **Choose files** in the [disconnected row](./local-tracks.md#reopen-files-after-a-refresh). Select all three files together or choose the original GTF or GFF3 to rebuild them. To reopen the files automatically, use **Tracks → [Remember Local Files](../use-the-browser/pick-genome.md#remember-local-files)**. To add a new track instead, open **Tracks → Local Tracks → Add Local Track**, choose **refBed**, select all three files and click **Add Track**. For an input named `genes.gtf`, expect these three files.

| File | Purpose |
| --- | --- |
| `genes.refbed.gz` | Transcript models with exons and coding regions |
| `genes.refbed.gz.tbi` | Coordinates for displaying a region |
| `genes.refbed.gz.names.tsv.gz` | Search by symbol, gene ID or transcript ID |

Local files do not travel with a session link. To share a public track, [host the three files together](#hosting) and [add a remote refBed](#remote) or [configure a data hub](#hub). Keep the three files from the same build together.

### Check your input

- **GTF** needs exons with `gene_id` and `transcript_id`. Include `gene_name` for symbol search. The builder can infer transcript bounds from exons when transcript lines are absent. See the [GENCODE format](https://www.gencodegenes.org/pages/data_format.html).
- **GFF3** needs explicit transcript records. Use `ID` for genes and transcripts and `Parent` for relationships. Include all referenced parents. Shared exons can list several transcripts. See the [GFF3 specification](https://github.com/The-Sequence-Ontology/Specifications/blob/master/gff3.md).
- **Both formats** need exon records. CDS records alone cannot describe the full exons. The builder converts one-based inclusive input to zero-based, half-open refBed coordinates. It preserves sequence names. If the annotation has no gene symbol, search by gene ID.
- **Assembly checks** compare sequence names and lengths. A match does not establish the assembly version. Extra contigs stay in the ZIP. If nothing matches, a transcript extends past a chromosome end or multiple names map to the same sequence, you can download the files but cannot add them directly to that view.
- **Large files** must fit in browser memory. The builder stops above 2 GiB of uncompressed text or 5 million lines. The name index must fit within 32 MiB uncompressed and 1.5 million terms. Split larger inputs by chromosome, keeping each transcript with its gene and exons. The local Tabix index supports transcript ends through 536,870,912 bases. For larger coordinates, see [preparing a remote release](#release). For GENCODE with UCSC descriptions, use the [Python converter](#gtf).

## Try GENCODE v50 on hg38

To put this same track and search on your website, [download the gene explorer example](../embedding.md#javascript).

1. Open [Human hg38](https://epigenomegateway.wustl.edu/browser/?genome=hg38) and click the coordinates in the top bar to open **Find a region**. The **GENCODE v50** tab works even when the track is hidden.
2. Type `TP53` and select **TP53**. The heading shows **40 isoforms**. Scroll to the bottom of the first 30 and click **Show more isoforms (10)** to see all 40.
3. Hover over a transcript to see its exons, strand and description. Click the transcript to jump to its coordinates.
4. To see the gene models on the genome, open **Tracks → Annotation Tracks**, expand **hg38** and click **+** beside **GENCODE v50** under **Genes**.

![TP53 in the GENCODE v50 tab with the description, coding sequence, untranslated regions and isoform list](../use-the-browser/img/browsing-ui-gene-isoforms.png)

| Try searching for | What to look for |
| --- | --- |
| `ENSG00000141510` | The Ensembl gene ID finds TP53 without a version suffix. |
| `ENST00000269305.9` | Select TP53 and the matching transcript to jump to `chr17:7668421-7687490`. |
| `SHOX` | Choose between separate loci on chromosomes X and Y. |

**Reference genes** still searches the original hg38 collections together, including RefSeq, MANE and earlier GENCODE releases. Switching to this tab clears your file search. Type the symbol again to query the reference service. See [Gene search](../use-the-browser/browsing-ui.md#gene-search) for keyboard controls and comparisons.

## Downloads {#downloads}

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/refbed/eg3-refbed-tools.zip')} download="eg3-refbed-tools.zip">Download refBed tools (ZIP)</a>

The ZIP contains three Python scripts, tests, instructions, two JSON examples and checksums. You can also download [prepare_gencode.py](https://raw.githubusercontent.com/twlab/eg3/main/scripts/prepare_gencode.py), [prepare_refbed_release.py](https://raw.githubusercontent.com/twlab/eg3/main/scripts/prepare_refbed_release.py) and [build_refbed_index.py](https://raw.githubusercontent.com/twlab/eg3/main/scripts/build_refbed_index.py) separately. Keep all three in the same folder.

| I want to… | Start with |
| --- | --- |
| Convert GTF or GFF3 in my browser | [Build a local track and both indexes](#builder). |
| Load the example without running scripts | <a href={useBaseUrl('/downloads/refbed/gencode-v50-hg38.json')} download="gencode-v50-hg38.json">Download the hg38 hub</a> and [open it in Remote Tracks](#hub). |
| Build all three files from GENCODE | [Convert a GTF](#gtf) with `prepare_gencode.py` and `build_refbed_index.py` together. |
| Package existing transcripts for a new release | [Validate and build all three files](#release) from an existing refBed. |
| Make my current refBed searchable | [Build only the name index](#existing) with `build_refbed_index.py`. |
| Configure an EG3 mirror | <a href={useBaseUrl('/downloads/refbed/gencode-v50-hg38-entry.json')} download="gencode-v50-hg38-entry.json">Download a single catalog entry</a> and [set the preferred search annotation](#catalog). |

### Published v50 files

Use these links to download the hg38 example or copy a file address. The two indexes serve different purposes.

| File | What the Browser reads | Remote Tracks field |
| --- | --- | --- |
| [gencode.v50.annotation.refbed.gz](https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz) | Transcript coordinates, exons and descriptions | **File URL** |
| [gencode.v50.annotation.refbed.gz.tbi](https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz.tbi) | Locations of compressed blocks for a genomic region | **Index URL** |
| [gencode.v50.annotation.refbed.gz.names.tsv.gz](https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz.names.tsv.gz) | Gene symbols, transcript IDs and gene IDs | **Gene search index URL** |

To verify a download, save <a href={useBaseUrl('/downloads/refbed/SHA256SUMS')} download="SHA256SUMS">SHA256SUMS</a> beside the three files. Run `shasum -a 256 -c SHA256SUMS` in that directory.

## Add a remote refBed {#remote}

Hosting the name index alone does not enable search. To use it in the current view, add the track with its name index URL. To make the tab available whenever someone opens the genome, [add the indexed track to the genome catalog](#catalog). The hg38 catalog already includes v50.

1. In **Tracks → Remote Tracks → Add Tracks**, choose **refBed**. Paste the HTTPS address of the compressed data into **File URL**. For the hg38 example, copy the line below.

   ```text
   https://washu-track-host.s3.amazonaws.com/public/hg38/gencode/v50/gencode.v50.annotation.refbed.gz
   ```

2. Leave **Index URL** blank for the example. Its Tabix URL is the data URL followed by `.tbi`. For a [CSI index](#long-contigs), a custom location or a signed URL, paste the full index URL.
3. Beside **Gene search index URL**, select **Use default** to append `.names.tsv.gz` to the data path, or paste the name index URL. The file must already exist. If you need one, [build a name index](#existing). Leave this field blank for display only.
4. Check **Assembly**, enter a **Track label** and click **Add Track**. Click the coordinates in the top bar to open **Find a region**. Select the track's tab and search for a gene. On hg38, the example shares the **GENCODE v50** tab because the data and both index URLs match the catalog.

![Remote Tracks filled in for hg38, with the Tabix URL left blank and Use default filling the name index URL](./img/file-tracks-refbed-search.png)

**Use default** follows changes to the file path and omits query parameters and fragments. If your host requires signed URLs, give each index its own complete URL.

For [files on your computer](./local-tracks.md), select the data and Tabix pair for display. Include the matching name index in the same selection to enable search.

## Load a data hub {#hub}

On hg38, open **Tracks → Remote Tracks → Add Data Hubs**. Paste this address into **Remote Hub URL** and click **Load Hub**.

```text
https://epgg.github.io/downloads/refbed/gencode-v50-hg38.json
```

You can also <a href={useBaseUrl('/downloads/refbed/gencode-v50-hg38.json')} download="gencode-v50-hg38.json">download the same hub JSON</a> and drop it on **Upload Hub File**. Both methods open the hosted GENCODE v50 track.

![Add Data Hubs with the hg38 example URL ready to load and the Upload Hub File drop area below](./img/refbed-hub.png)

The [complete data hub example](../datahub/example_datahub.md#example-refbed-track) uses `"showOnHubLoad": true` to display the track. Set `options.searchIndex` to the name index. Set top-level `indexUrl` for a `.csi` file or a custom Tabix URL. A hub uploaded from your computer needs full file URLs. A hosted hub can use [paths relative to the JSON file](../datahub/track_properties.md#search-index).

The example shares the built-in v50 search tab because all three file URLs match. A different indexed hub track gets its own tab when displayed. The Browser fetches its name index when you select that tab.

## Build from a GENCODE GTF {#gtf}

### Get the inputs

Extract the [tools ZIP](#downloads). Put the following downloads in the folder that contains `prepare_gencode.py` and `build_refbed_index.py`.

1. Download [gencode.v50.annotation.gtf.gz](https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/release_50/gencode.v50.annotation.gtf.gz), the **Comprehensive gene annotation → CHR → GTF** file from [GENCODE human release 50, GRCh38.p14](https://www.gencodegenes.org/human/release_50.html). Keep the original grouping of genes, transcripts and exons. Sorting the GTF first breaks that grouping.
2. For short descriptions, also download the [UCSC hg38 kgXref table](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/kgXref.txt.gz). Save a copy with the GTF. The table at this address changes over time.

### Run the converter

Open a terminal in the extracted tools folder. These commands use Python 3.11 on macOS or Linux with [pysam 0.22.0](https://pypi.org/project/pysam/0.22.0/). The converter uses pysam for bgzip compression and Tabix indexing.

```sh
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install pysam==0.22.0
python prepare_gencode.py gencode.v50.annotation.gtf.gz \
  --kgxref kgXref.txt.gz --output-dir v50
```

The converter writes all three files into `v50/`. It sorts the transcript rows in memory and requires a local filesystem that supports hard links. Choose a fresh output directory for each run. It stops if an output file already exists.

For another release, change the input filename and output directory. Supply a matching table for that assembly or omit `--kgxref kgXref.txt.gz` to keep plain gene ID and biotype metadata. Both modes support gene ID search.

<details>
<summary>Check the example inputs and results</summary>

The example used the following SHA-256 values. Run `shasum -a 256 gencode.v50.annotation.gtf.gz kgXref.txt.gz` to compare your copies.

```text
83fba3e9b03f0b8c958f3595c6c350adc55f468abf8b0e47b6d5284cfe13a453  gencode.v50.annotation.gtf.gz
808a169e5482f64567884cfa826d6a1468f8ea9a61c7187fb4891cce8a42a14e  kgXref.txt.gz
```

The July 16, 2026 UTC snapshot of kgXref matched all 644,292 v50 transcript IDs and symbols. A match does not guarantee a useful description. The converter used biotype labels for 97,202 transcripts. A different snapshot may produce different text and checksums. Check the reported match count. If there are no matches, the converter stops.

To run the included tests after installing pysam, use `python -m unittest discover -s .` from the extracted folder.

</details>

### How descriptions and exons are prepared

The converter checks **both** the versioned transcript ID and gene symbol against columns 1 and 5 of [kgXref](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/kgXref.sql). It reads descriptions from column 8, skipping empty or symbol-only text. Within a versioned gene, it can share an unambiguous description across isoforms. It prefers HGNC, then RefSeq, UniProt and other UCSC text. If none is suitable, the label describes the GENCODE biotype.

The description and its source are stored in refBed column 12. Search shows the short description. Click a gene in the track and expand **Annotation details** for the source, gene ID and biotypes. The Browser does not need to contact UCSC for each lookup.

![TP53 track popup showing tumor protein p53, HGNC via UCSC kgXref and the Ensembl gene ID](./img/refbed-v50-tooltip.png)

The converter changes [GTF coordinates](https://www.gencodegenes.org/pages/data_format.html) to zero-based, half-open refBed intervals. It includes annotated stop codons in the coding span for transcripts with CDS features. For transcripts without CDS it sets both coding coordinates to the transcript start.

## Prepare a complete release from refBed {#release}

Use `prepare_refbed_release.py` from the [tools ZIP](#downloads) to build data and both indexes together. It accepts plain text, gzip or BGZF in [refBed format](./file-tracks.md#refbed). For an existing BGZF file with a working coordinate index, you can [build just the name index](#existing).

For example, the original yeast SGD import file `sgdGene_load` contains 6,692 refBed records. Use the matching [sacCer3 chromosome list](https://raw.githubusercontent.com/twlab/eg3-genomes/main/source/assemblies/sacCer3/chromosomes.json). For another assembly, use its own `chromosomes.json` from the [genome catalog](https://github.com/twlab/eg3-genomes/tree/main/source/assemblies). The list is an array of objects such as `{"name": "chrI", "length": 230218}`.

With [pysam installed](#gtf), run this command in the folder with your scripts and input files.

```sh
python prepare_refbed_release.py sgdGene_load release/sgdGene.refbed.gz \
  --chromosomes chromosomes.json
```

The tool checks chromosome bounds, coding regions and exons, sorts the rows, chooses TBI or CSI and reads back the indexed records. By default it preserves the input fields, including descriptions, and refuses to overwrite a release. On the negative strand, exon pairs can be in ascending genomic order or descending transcript order. The tool checks that each start stays paired with its end and rejects mixed order or overlapping exons. Use a local folder that supports hard links and has space to stage all three files.

**Optional for assemblies with extra scaffolds.** By default, the name index includes every contig. When the browser lists only a subset of those contigs, add `--catalog-search-only` to keep unavailable loci from crowding out autocomplete suggestions. For example, use the mm10 chromosome list with its RefSeq input.

```sh
python prepare_refbed_release.py MM10_RefSeq_Gene.bed release/refGene.refbed.gz \
  --chromosomes chromosomes.json --catalog-search-only
```

The data file and coordinate index still contain all records. The name index uses only exact chromosome names in your list. Check `searchRows` against the total `rows` in the manifest and review `unmatchedContigs` for naming differences. For example, `MT` does not match `chrM`. Rebuild the name index if the assembly's chromosome list changes.

1. Check `release/sgdGene.refbed.gz.manifest.json`. Compare the record counts with the input. Review `unmatchedContigs` before publication. These records remain in the file but the browser may be unable to navigate to them. `skippedLines` counts comments and blank lines. Keep the manifest and its file checksums for future verification.
2. Upload the BGZF file, coordinate index and name index together in a new versioned directory. For [CSI](#long-contigs), set the full `indexUrl`.
3. Test a few symbols and transcript IDs through [Remote Tracks](#remote). Confirm the isoforms, descriptions and jump coordinates. Then [add the annotation to the catalog](#catalog). Keep the original release available for saved sessions.

### Match a chromosome name to the assembly

If the data and browser use different names for the same sequence, first confirm that the sequences and coordinates agree. Renaming a chromosome does not convert coordinates between assemblies. For example, the danRer10 Ensembl 91 input uses `chrMT` for the chromosome listed as `chrM` in the [danRer10 chromosome list](https://raw.githubusercontent.com/twlab/eg3-genomes/main/source/assemblies/danRer10/chromosomes.json).

```sh
python prepare_refbed_release.py Danio_rerio.GRCz10.91.chr_Gene.bed release/Ensembl_GRCz10_91.refbed.gz \
  --chromosomes chromosomes.json --rename-contig chrMT=chrM --catalog-search-only
```

`--rename-contig OLD=NEW` changes exact matches in the first column before validation and indexing. The data and both indexes use the new name. All other fields stay unchanged. The option accepts one pair. The old name must occur only in the input, and the new name only in the chromosome list. The builder checks coordinates against the destination length. The manifest records the mapping and row count under `contigRename`.

Check the new files together. For this example, 37 rows change chromosome name. Search the Ensembl file for `mt-co1`, select `ENSDART00000093606` and confirm that the transcript appears at `chrM:6425-7975`.

### MANE identifiers

For MANE records with `maneStat` in the final JSON column, the name builder also indexes `Ensembl id`, `NCBI id`, `Ensembl protein`, `NCBI protein` and `NCBI gene`. For example, the hg38 MANE v1.0 record for TP53 is searchable by `NM_000546.6`, `ENST00000269305.9`, `NP_000537.3`, `ENSP00000269305.4`, `GeneID:7157` or `7157`. These IDs point to the same gene. Selecting a transcript or protein ID puts the matching transcript first and keeps other isoforms visible. Rebuild the name index to make those keys searchable in an existing MANE file.

## Add search to an existing refBed {#existing}

If you used the GENCODE converter, skip this step. For an existing [refBed](./file-tracks.md#refbed), <a href={useBaseUrl('/downloads/refbed/eg3-refbed-tools.zip')} download="eg3-refbed-tools.zip">download the refBed tools ZIP</a> and extract `build_refbed_index.py` beside your data file. This script needs only Python 3.

For a large assembly, check the [long chromosome instructions](#long-contigs) before choosing an index. If you have plain, tab-separated transcripts, first [install bgzip and tabix](https://www.htslib.org/download/) and prepare the data in a fresh directory. Skip this block if you already have a bgzip file and its matching Tabix index.

```sh
LC_ALL=C sort -k1,1 -k2,2n genes.refbed | bgzip -c > genes.refbed.gz
tabix -p bed genes.refbed.gz
```

Run the name index builder on the final data file.

```sh
python3 build_refbed_index.py genes.refbed.gz
```

It writes `genes.refbed.gz.names.tsv.gz`, replacing any previous name index at that path. A second argument selects a different output filename.

Upload the name index beside the data and coordinate index. To test it, [add the remote track](#remote) and search for a known gene. To enable search for other users, set `options.searchIndex` in the [hub](#hub) or [genome catalog](#catalog). If you replace the files at the same URLs, [reload the track and search index](#refresh).

The script indexes symbols in column 7 and transcript IDs in column 8. To include a gene ID, start column 12 with `Gene ID:ENSG00000141510.21` or put a JSON object like this in column 12.

```json
{"Ensembl gene":"ENSG00000141510.21","description":"tumor protein p53"}
```

Free text in column 12 can describe a gene but does not supply a searchable ID. A name index supports up to 32 MiB of expanded text and 1,500,000 terms.

### Long chromosomes and CSI indexes {#long-contigs}

For a remote refBed with coordinates beyond 536,870,912 bases on a chromosome, use a [CSI index](https://www.htslib.org/doc/tabix.html) for the whole file. After sorting and compressing the file with bgzip, use these commands to create the coordinate and name indexes.

```sh
tabix -C -p bed genes.refbed.gz
python3 build_refbed_index.py genes.refbed.gz
```

Upload the data, `genes.refbed.gz.csi` and `genes.refbed.gz.names.tsv.gz` together. In **Remote Tracks**, paste the full `.csi` URL into **Index URL**. EG3 detects CSI by the end of the URL path, before any query string. Leaving the field blank still selects TBI. For a hub or genome catalog, specify both indexes on the track.

```json
{
  "type": "refbed",
  "name": "Long chromosome genes",
  "url": "https://example.org/genes.refbed.gz",
  "indexUrl": "https://example.org/genes.refbed.gz.csi",
  "options": { "searchIndex": "https://example.org/genes.refbed.gz.names.tsv.gz" }
}
```

Test a transcript beyond the TBI limit both by navigating to its coordinates and by searching for its ID. This option applies to remote refBed tracks. The local file picker continues to expect a matching `.tbi`.

## Host the files {#hosting}

1. Put all three files in a versioned folder. In the S3 console, open your track bucket, navigate to the folder, choose **Upload → Add files**, select the three files and choose **Upload**.
2. Use reader-accessible HTTPS URLs. Configure [CORS and byte-range requests](./file-tracks.md#configure-your-web-server-to-enable-cors) for the Browser origin. Serve the original bytes with **Content-Encoding** unset. CORS and file access permissions are separate.
3. After [adding the track](#remote), try a symbol and a transcript ID in **Find a region**. Check that the transcript opens at the expected locus. When you replace the data, rebuild both indexes and publish a new set of URLs. Even changing just the description can change the byte offsets used by Tabix.

## Refresh files at the same URLs {#refresh}

Finish uploading the new files before reloading. If the compressed data changed, rebuild the Tabix and name indexes from that exact file. Reusing an older Tabix index can point the Browser to the wrong blocks.

| What changed? | What to do |
| --- | --- |
| The visible track or its indexes | Right-click that track alone and choose **Reload track**. The Browser redraws the current region with fresh data and Tabix information. It also clears the configured name index. An open search refreshes immediately. Otherwise the next lookup fetches it. |
| Only search needs refreshing, or the track is hidden | Open **Find a region**, choose the refBed tab and click **Reload index**. This downloads the name index again, even with an empty search box. Selecting a result reads the updated Tabix index and transcript data. The track drawing stays as it was. |

For local files, select the updated files again in [Local Tracks](./local-tracks.md).

For web files both actions bypass the local browser cache for the refreshed files. The search keeps your query, closes any stale transcript preview and checks the new results. Other annotation tabs keep their indexes. If the download fails, choose **Retry**. **Reference genes** uses a web service and has no file index to reload.

If an old copy still appears, check the URLs and the files served by your host or content delivery network. A browser reload cannot purge a server cache. For a release shared with many people, publish the three files at new versioned URLs so readers pick them up without a manual refresh.

## Choose the default for a mirror {#catalog}

Insert the <a href={useBaseUrl('/downloads/refbed/gencode-v50-hg38-entry.json')} download="gencode-v50-hg38-entry.json">example catalog object</a> in the `Genes` array of your genome's `annotationTracks.json`. For hg38 the [catalog](https://github.com/twlab/eg3/blob/main/eg-tracks/src/models/genomes/hg38/annotationTracks.json) already contains v50. For another release, update the name, label, URLs and colors. On a mirror with a site catalog, [publish the updated assembly JSON](../genomehub.md#annotation). If you edit the [bundled genome](../developer/add-genome.md), rebuild the Browser.

The Browser checks the active genome's catalog for refBed entries with a data URL and a valid `options.searchIndex` URL. Both `type` and `filetype` are accepted in the catalog. The first searchable refBed or [bigGenePred](./file-tracks.md#biggenepred) track in catalog order supplies the default search tab. When refBed is first, EG3 loads its name index in the background. Other catalog releases load their name indexes when you select their tabs, even if the tracks are hidden. The genome's `defaultTracks` list independently controls which tracks are drawn at startup.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Gene search is unavailable | This assembly has no configured reference search or searchable gene track. You can still navigate by coordinates. [Build a local track](#builder) or [add a remote refBed with a name index](#remote) for this assembly. |
| The track draws but there is no new tab | Check the assembly and name index field. A catalog entry with the same three URLs already supplies a tab. |
| Names appear but no transcripts load | Verify the data and Tabix URLs, byte ranges and CORS. All three files must belong to the same build. |
| The track shows fewer rows than the search list | Right-click the track, choose **Full** display and increase **Max rows**. Distinct transcript IDs can share the same outer coordinates. |
| I need an older hg38 gene set | Search **Reference genes** or add a [service-backed gene track](./api-tracks.md#gene-annotation-tracks) from **Annotation Tracks**. |
