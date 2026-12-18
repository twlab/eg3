# WashU Epigenome Browser Documentation

You can visit the documentation site [here](https://epgg.github.io/).


### Installation

```
$ yarn
```

### Local Development

```
$ yarn start
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

### Publish GenomeHub tools

The start, build and deploy scripts generate `static/downloads/eg3-genomehub-tools.zip` from the current checkout. Use Node.js 22 and install the workspace dependencies from the repository root. Run `node scripts/package-genomehub.mjs` there to refresh the download alone or `node --test scripts/genomehub.test.mjs scripts/genark.test.mjs` to check the publishing workflow.

### Publish refBed tools

From the repository root, run `python3 scripts/package_refbed.py` after changing the converter, index builder, tests, tools README, v50 example or checksums. It regenerates the downloadable hub and catalog JSON from the hg38 catalog and bundles the files in `docs/static/downloads/refbed/`. Commit the refreshed downloads with the source. Use `python3 scripts/package_refbed.py --check` to verify them without writing files.

### Build

```
$ yarn build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

