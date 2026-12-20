# Searchable refBed tools for EG3

The [illustrated guide](https://epgg.github.io/tracks/searchable-refbed) includes the Remote Tracks form, search previews, data hubs and hosting instructions. Keep the three Python tools together. Once you have your input files and Python dependencies, all three work offline.

## Try the published example

Open [hg38](https://epigenomegateway.wustl.edu/browser/?genome=hg38) and choose **Tracks → Remote Tracks → Add Data Hubs → Upload Hub File**. Select `gencode-v50-hg38.json`. This hub uses the hosted files. Open the coordinates in the top bar, choose **GENCODE v50** and try `TP53`, `ENSG00000141510` or `ENST00000269305.9`.

The separate `gencode-v50-hg38-entry.json` is one object for a mirror's `annotationTracks.json`. Only the hub is an array. To reuse the templates, update the name, label, data URL and search index URL together.

## Build all three files from GENCODE

These commands use Python 3.11 on macOS or Linux. Run them in this folder. Download the [GENCODE v50 comprehensive CHR GTF](https://ftp.ebi.ac.uk/pub/databases/gencode/Gencode_human/release_50/gencode.v50.annotation.gtf.gz) and [UCSC hg38 kgXref](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/kgXref.txt.gz) here first. Keep the GTF in its original order.

```sh
python3.11 -m venv .venv
. .venv/bin/activate
python -m pip install pysam==0.22.0
python prepare_gencode.py gencode.v50.annotation.gtf.gz \
  --kgxref kgXref.txt.gz --output-dir v50
```

Use a fresh local output directory that supports hard links. The converter sorts transcript rows in memory and refuses to replace existing files. Use a matching GTF and table for a different release. The optional `--kgxref` flag adds short descriptions and sources. Omit it for plain gene ID and biotype metadata. The UCSC table changes over time. Record your input versions and review the number of matched transcripts.

## Package an existing annotation release

Use this workflow when your input already has 11 or 12 [refBed fields](https://epgg.github.io/tracks/file-tracks#refbed). For example, the original yeast SGD import file is named `sgdGene_load`. An arbitrary database dump or a UCSC genePred file needs conversion first.

Install pysam as above. Download the matching assembly's `chromosomes.json` from the [EG3 genome catalog](https://github.com/twlab/eg3-genomes/tree/main/source/assemblies) or provide your own array of chromosome names and lengths. For the sacCer3 example, run the following in the folder containing those two inputs and the scripts.

```sh
python prepare_refbed_release.py sgdGene_load release/sgdGene.refbed.gz \
  --chromosomes chromosomes.json
```

The builder checks transcript, coding and exon bounds. Negative-strand transcripts can list exon pairs in ascending genomic order or descending transcript order. The original order is preserved. Mixed order and overlapping exons cause an error. It sorts the rows, compresses the data and reads every record back using the coordinate index. It retains duplicate records, unknown contigs, empty descriptions and structured JSON. Check `unmatchedContigs` and the row counts in `sgdGene.refbed.gz.manifest.json` before publishing. `skippedLines` counts blank and comment lines. The manifest includes SHA-256 hashes of the inputs and all three output files. Archive it with the release.

By default all contigs are searchable in the name index. Add `--catalog-search-only` to the command above to restrict name search to exact chromosome names from `chromosomes.json`. This keeps unplaced scaffolds from using up autocomplete suggestions on assemblies that cannot display them. The BGZF and coordinate index retain every record. The manifest then includes `searchScope` set to `catalog` and `searchRows` for the number of transcript rows used for search. Compare that count with `rows` and review `unmatchedContigs` for spelling differences such as `MT` versus `chrM`. The flag does not translate aliases. Rebuild the name index if the chromosome list changes.

Host the data, its `.tbi` or `.csi` coordinate index and its `.names.tsv.gz` search index in a new versioned folder. Set `options.searchIndex` in the catalog. For CSI, set `indexUrl` explicitly. The builder works in memory and needs a local output folder that supports hard links. It refuses to replace a previous release.

For MANE records with `maneStat` in the final JSON column, the index includes the Ensembl and NCBI transcript and protein IDs and both forms of the NCBI gene ID. Search for `7157`, `GeneID:7157` or `ENST00000269305.9` in the human v1.0 file to find TP53.

### Match a chromosome name to the assembly

If the data and browser use different names for the same sequence, first confirm that the sequences and coordinates agree. Renaming a chromosome does not convert coordinates between assemblies. For example, the danRer10 Ensembl 91 input uses `chrMT` for the chromosome listed as `chrM` in the [danRer10 chromosome list](https://raw.githubusercontent.com/twlab/eg3-genomes/main/source/assemblies/danRer10/chromosomes.json).

```sh
python prepare_refbed_release.py Danio_rerio.GRCz10.91.chr_Gene.bed release/Ensembl_GRCz10_91.refbed.gz \
  --chromosomes chromosomes.json --rename-contig chrMT=chrM --catalog-search-only
```

`--rename-contig OLD=NEW` changes exact matches in the first column before validation and indexing. The data and both indexes use the new name. All other fields stay unchanged. The option accepts one pair. The old name must occur only in the input, and the new name only in the chromosome list. The builder checks coordinates against the destination length. The manifest records the mapping and row count under `contigRename`.

Check the new files together. For this example, 37 rows change chromosome name. Search the Ensembl file for `mt-co1`, select `ENSDART00000093606` and confirm that the transcript appears at `chrM:6425-7975`.

## Add search to a prepared refBed

If you already have a sorted bgzip file and its Tabix index, this step needs only Python 3. It replaces an existing name index at the output path. Skip it if you just ran the converter.

```sh
python3 build_refbed_index.py genes.refbed.gz
```

## Publish or check the files

Serve the `.refbed.gz`, `.refbed.gz.tbi` and `.refbed.gz.names.tsv.gz` files together at versioned HTTPS URLs with CORS, byte ranges and no HTTP Content-Encoding. In **Remote Tracks → Add Tracks**, select **refBed**, paste the data URL and click **Use default** beside **Gene search index URL**. For nonstandard locations, fill in both index URLs.

After replacing files at the same URLs, finish publishing all three before using **Reload track** on the displayed track. For a hidden annotation, open **Regions**, select its tab and choose **Reload index** to refresh search.

The three [published v50 files](https://epgg.github.io/tracks/searchable-refbed#downloads) are separate from the tools. Place the included `SHA256SUMS` next to those downloads and run `shasum -a 256 -c SHA256SUMS` in that directory. The checksums identify that published set. Different kgXref snapshots and compression libraries can change the output.

Run the optional offline tests after installing pysam with `python -m unittest discover -s .` from this folder.
