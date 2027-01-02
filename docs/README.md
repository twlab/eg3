# WashU Epigenome Browser documentation

Edit the Markdown in [docs/](docs/) in `twlab/eg3`. The [public guide](https://epgg.github.io/) is built from this repository. Run the commands below from the EG3 repository root with a current Node.js 22 release (22.12 or later) and Yarn Classic.

## Preview a change

```sh
yarn install --frozen-lockfile
yarn workspace eg3-docs start
```

For a production-mode preview of the current source, run `yarn workspace eg3-docs build` and `yarn test:embed`. These commands build and test the browser package in your checkout. A development build can differ from the package on npm.

Both previews and the public guide rebuild the [yeast and fly downloads](../scripts/genome-examples/README.md) offline from the checked-in FASTA and GTF files. The guide offers in-page exploration when its embed package supports project ZIPs (64.2.0 or later).

## Updating the HTML parser dependencies

Docusaurus still uses selectors that call `domutils.isTag`. [domutils 4](https://github.com/fb55/domutils/blob/v4.1.2/src/index.ts) no longer exports it. Four Yarn resolutions in the [workspace manifest](../package.json) route these documentation dependencies through a [private adapter](compat/domutils/index.js). It re-exports the pinned npm package and supplies `isTag` from `domhandler`.

Keep the adapter version distinct from its upstream dependency, using the `-eg3.1` suffix. Yarn Classic can merge identical versions into a single lockfile entry. Check that `yarn.lock` retains a separate npm tarball and integrity hash for `domutils`. Both guide builds run [the selector and SVG checks](scripts/check-domutils.mjs). Remove the adapter and resolutions once the upstream packages support domutils 4 directly.

### Why guide HTML is preserved

Docusaurus and html-webpack-plugin both import `html-minifier-terser`. Skipping minification in the build settings alone still installs it. Two scoped Yarn resolutions point these imports at [a local function](compat/guide-html/index.cjs) that returns the generated HTML unchanged. Webpack still optimizes the JavaScript and CSS bundles. The lockfile retains the requested module names, but the implementation is local.

Both builds [check the two imports](scripts/check-guide-html.mjs) and verify that React comments, code samples and inline scripts survive. When both upstream tools can use a patched implementation, remove the two resolutions, the local package and the prebuild checks for it. Refresh `yarn.lock` and test both guide builds, including `node scripts/genome-examples/check-guide.mjs` after each build.

## Publishing

1. Open an EG3 PR and review the preview. Merge into `main` after [CI](https://github.com/twlab/eg3/actions/workflows/ci.yml) passes.
2. The [Pages workflow](https://github.com/epgg/epgg.github.io/actions/workflows/eg3-docs.yml) checks the current `twlab/eg3` main commit hourly. It waits for a successful CI push run on that exact commit. When the commit differs from the [published revision](https://epgg.github.io/eg3-build.json), it builds the site and publishes the result through GitHub Pages. To publish sooner, use **Run workflow** on `master` in that repository.
3. Check the revision, open [the embedding guide](https://epgg.github.io/embedding) and try the example. If a build fails, the previous site stays available. Fix the source or revert the affected change in EG3 and wait for green CI.

The Pages repository only needs the workflow and its instructions. Its old generated HTML is a fallback for the previous branch-based deployment. Avoid running Docusaurus deploy on that branch. Browser rollouts and npm releases are separate.

To reproduce the site in `docs/build`, run the following commands.

```sh
yarn workspace eg3-docs build:site
yarn workspace eg3-docs serve
```

### Embedding downloads

Local `start` and `build` use [the preview configuration](docusaurus.preview.config.js) to link the package built from this checkout. Use `build:site` to test the published download separately, including when the source version is ahead of npm.

The public site checks the SHA-512 integrity in [embed-release.json](embed-release.json) before packaging the standard and Basic standalone ZIPs from the [published npm archive](https://www.npmjs.com/package/@twlab/eg). For an offline build with dependencies installed, set `EG3_EMBED_ARCHIVE` to an absolute path to that archive. The same integrity check applies. Update the version and digest after a [package release](../eg-browser/embed/RELEASING.md). The [guide](docs/embedding.md) reads the download version automatically. The [download builder](../scripts/embed-downloads.mjs) uses the archive’s `embed-basic.js` as `embed.js` in the Basic ZIP so both examples use the same HTML.

### GenomeHub tools

The preview and public builds generate `static/downloads/eg3-genomehub-tools.zip` from this checkout. Run `node scripts/package-genomehub.mjs` to refresh the download alone or `node --test scripts/genomehub.test.mjs scripts/genark.test.mjs` to check the tools.

### refBed tools

Run `python3 scripts/package_refbed.py` after changing the converter, index builder, tests, tools README, v50 example or checksums. It regenerates the downloadable hub and catalog JSON from the hg38 catalog and bundles the files in `docs/static/downloads/refbed/`. Commit the refreshed downloads with the source. Run `python3 scripts/package_refbed.py --check` to verify them without writing files.
