# EG3 GenomeHub publishing tools

Install [Node.js 22](https://nodejs.org/) and run these commands from the folder containing `genomehub.cjs`. No package installation, network access or cloud credentials are needed. The tool uses the genome and track validators included in this release of the Browser.

## First use

If you already have a `source` folder, skip to **Make a change**.

To start with the bundled assemblies, create a new catalog.

```sh
node genomehub.cjs export ./genomes
```

For an existing catalog, copy the site's `index.json` and assembly files to `genomes` and skip the export. Then create a new editable source directory.

```sh
node genomehub.cjs verify ./genomes
node genomehub.cjs split ./genomes ./source
```

## Make a change

Edit the files in `source`. Keep them in version control. A build replaces edits made directly to generated files.

- `index.json` lists hub IDs in display order and sets the default hub.
- `hubs/<hub ID>.json` contains the hub label, species and their assembly IDs. Several hubs can share an assembly.
- `assemblies/<assembly ID>/genome.json` contains the ID, default region, optional twoBitURL and default tracks.
- In that same folder, edit `annotationTracks.json` for the annotation menu and gene search. Use `publicHubs.json` for track data hubs and `cytobands.json` for ideograms.
- `chromosomes.json` defines the coordinate system. Use a new assembly ID if chromosome names, lengths or order change.

For a first test, open `source/assemblies/hg38/annotationTracks.json` and change the label of `gencodeV50` to `GENCODE v50 (GRCh38)`. Run the following commands.

```sh
node genomehub.cjs check ./source
node genomehub.cjs build ./source ./genomes
node genomehub.cjs verify ./genomes
```

Only `hg38.json` should be listed as updated. Restore the original label and build again to undo the test.

## Publishing

The tool only writes local files. Test the linked data separately. To publish, copy changed assembly JSON files to the trusted static host and upload `index.json` last if it changed. Keep older assemblies listed for saved sessions. For a new mirror, set `genomeCatalogUrl` in the Browser's existing `config.json`. Use `./genomes/index.json` when hosting the generated directory alongside that config. Use HTTPS on public sites, allow CORS when needed, and revalidate with ETags on page reload.

See the [publishing guide](https://github.com/twlab/eg3/blob/main/docs/docs/genomehub.md) for examples and the [installation guide](https://github.com/twlab/eg3/blob/main/docs/docs/installation.md) for hosting details.
