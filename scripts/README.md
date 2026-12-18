# Searchable refBed tools for EG3

The [illustrated guide](https://epgg.github.io/tracks/searchable-refbed) includes the Remote Tracks form, search previews, data hubs and hosting instructions. The two Python scripts work offline. Keep them together.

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
