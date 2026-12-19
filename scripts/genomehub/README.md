# EG3 GenomeHub publishing tools

Install [Node.js 22](https://nodejs.org/) and run these commands from the folder containing `genomehub.cjs`. No package installation or cloud credentials are needed. Only the optional [GenArk import](#import-from-ucsc-genark) uses the network to download missing metadata. The tool uses the genome and track validators included in this release of the Browser.

## First use

If you already have a `source` folder, skip to **Make a change** or [import assemblies from GenArk](#import-from-ucsc-genark). For a GenArk-only catalog, go directly to the import.

To start with the bundled assemblies, create a new catalog.

```sh
node genomehub.cjs export ./genomes
```

For an existing catalog, copy the site's `index.json` and assembly files to `genomes` and skip the export. Then create a new editable source directory.

```sh
node genomehub.cjs verify ./genomes
node genomehub.cjs split ./genomes ./source
```

## Import from UCSC GenArk

Choose a versioned accession from [UCSC GenArk](https://hgdownload.soe.ucsc.edu/hubs/). To try the African savanna elephant, run the following command.

```sh
node genomehub.cjs genark GCA_030020305.1 ./source --cache ./genark-cache
```

A new source path creates a standalone GenArk catalog. In an existing catalog, this adds assemblies to the `genark` hub while preserving your default hub and edits to existing GenArk entries.

To import the 100 species in the bundled list, use the following command. You can supply your own UTF-8 list with one versioned accession per line, an optional display name after a tab and `#` comment lines.

```sh
node genomehub.cjs genark ./genark-pilot.tsv ./source --cache ./genark-cache
```

Keep the cache outside the source and published directories. Rerun after an interruption to reuse downloaded files. Existing assemblies are skipped, so import into a fresh source directory if you need a complete cache. Replace `--cache` with `--offline` to require saved metadata and prevent network requests.

The importer reads the hub description and chromosome sizes. Sequence and track files stay on UCSC’s servers. [Build the catalog](#build-the-catalog) and test the ruler, Simple Repeats when available and other BigBed annotations on your mirror.

New assemblies open one gene track if available. For HPRC Release 2, the importer first checks CAT and Liftoff and also opens native ONT methylation where available. The general gene priority is RefSeq, NCBI GenBank, Ensembl and Augustus predictions in that order. Additional models remain available under **Tracks → Annotation Tracks → Genes**. The importer enables bigGenePred search when GenArk lists the `name` index and matching Trix files. Augustus predictions in the pilot are display only. On tiger (`GCF_018350195.1`), try `TP53` in the RefSeq search tab.

To update an existing assembly, import it into a fresh directory. Under `assemblies/<ID>/`, merge the desired `Genes` entries in `annotationTracks.json` and `defaultTracks` in `genome.json` into your original source, then rebuild.

Review [UCSC’s terms](https://genome.ucsc.edu/conditions.html) and assembly-specific restrictions before deployment. Credit [GenArk, Clawson et al. (2023)](https://doi.org/10.1186/s13059-023-03057-x).

## Make a change

Edit the files in `source`. Keep them in version control. A build replaces edits made directly to generated files.

- `index.json` lists hub IDs in display order and sets the default hub.
- `hubs/<hub ID>.json` contains the hub label, species and their assembly IDs. Several hubs can share an assembly.
- `assemblies/<assembly ID>/genome.json` contains the ID, default region, optional twoBitURL and default tracks.
- In that same folder, edit `annotationTracks.json` for the annotation menu and gene search. Use `publicHubs.json` for track data hubs and `cytobands.json` for ideograms.
- `chromosomes.json` defines the coordinate system. Use a new assembly ID if chromosome names, lengths or order change.

## Build the catalog

For an optional test on a catalog containing hg38, change the label of `gencodeV50` in `source/assemblies/hg38/annotationTracks.json` to `GENCODE v50 (GRCh38)`.

```sh
node genomehub.cjs check ./source
node genomehub.cjs build ./source ./genomes
node genomehub.cjs verify ./genomes
```

If the label was the only change to an existing build, only `hg38.json` should be listed as updated. Restore the original label and build again to undo the test.

## Publishing

The tool only writes local files. Test the linked data separately. To publish, copy changed assembly JSON files to the trusted static host and upload `index.json` last if it changed. Keep older assemblies listed for saved sessions. For a new mirror, set `genomeCatalogUrl` in the Browser's existing `config.json`. Use `./genomes/index.json` when hosting the generated directory alongside that config. Use HTTPS on public sites, allow CORS when needed, and revalidate with ETags on page reload.

See the [publishing guide](https://github.com/twlab/eg3/blob/main/docs/docs/genomehub.md) for examples and the [installation guide](https://github.com/twlab/eg3/blob/main/docs/docs/installation.md) for hosting details.
