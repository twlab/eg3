# Releasing @twlab/eg

The embedding package has its own version. The source manifest is private. The build creates a separate, publishable package with the viewer, full Browser, types, examples and license notices. The docs build and CI never publish to npm.

## Prepare and test

1. Choose an unused version in `eg-browser/embed/package.json`. Review the package README and migration notes.
2. From the repository root with Node 22, Yarn Classic and Google Chrome installed, build and test the downloads. Set `CHROME_PATH` if using another Chromium executable.

```sh
yarn install --frozen-lockfile
yarn workspace eg3-docs build
yarn test:embed
node scripts/genome-examples/check-guide.mjs
```

For a packaging-only run, use `yarn package:embed` in place of the docs build and skip `check-guide.mjs`. Both builds write to `docs/static/downloads/embed/`. The package test installs the local tarball offline and checks the JavaScript and React APIs in a host app. Extract `eg3-embed.zip` and `eg3-embed-basic.zip` into separate folders and serve each over localhost. In each example, choose **EGFR**, search for **TP53** and select a transcript. Check that the viewer and the link back to the Browser show the same region.

From 64.1.0 the package also includes `@twlab/eg/embed/basic` and `@twlab/eg/viewer/basic`. The same offline tests check their import graphs, TypeScript declarations, server rendering and mixed-track behavior. Compare the gzip sizes printed by the build for each viewer separately. The tarball includes all variants.

3. Inspect the release from the repository root. Check the name and version, exports, examples, license, notices and file list. The tarball should contain only public distribution files.

```sh
version=$(node -p "require('./eg-browser/embed/package.json').version")
archive="./docs/static/downloads/embed/twlab-eg-${version}.tgz"
registry=https://registry.npmjs.org/
npm publish "$archive" --dry-run --access public --tag latest --ignore-scripts --registry="$registry"
```

## Publish an approved stable release

Use an npm account with publish access to the `twlab` organization. Run `npm login` if needed and complete npm's authentication in your browser. Keep credentials out of the repository. Use the exact archive that passed the tests. Rebuilding it requires retesting.

```sh
npm whoami --registry="$registry"
npm publish "$archive" --access public --tag latest --ignore-scripts --registry="$registry"
```

## Verify

Check that `latest` points to the intended version and compare the two integrity values below. If npm reports that it is processing the package, wait for the public registry to serve the release. If publication times out, check the registry before retrying. A published version cannot be reused.

```sh
npm view @twlab/eg dist-tags.latest --registry="$registry"
npm view "@twlab/eg@$version" dist.integrity --registry="$registry"
node -e "console.log('sha512-' + require('node:crypto').createHash('sha512').update(require('node:fs').readFileSync(process.argv[1])).digest('base64'))" "$archive"
```

From 64.2.0, the standard standalone ZIP includes `project.html` and `project.js`. Open the example, choose **Try example** and search for `DEMO1`. The Basic ZIP stays small and can reuse the same reader as needed.

After npm serves the verified archive, update `docs/embed-release.json` with the published version and integrity and review the instructions in `docs/docs/embedding.md`. The public download link follows the pinned version. Local previews show the source version. Confirm the [public guide build](../../docs/README.md#publishing) succeeds from the repository root with `yarn workspace eg3-docs build:site`. Run `node scripts/genome-examples/check-guide.mjs` again to check the yeast and fly examples against the downloaded release.

Install `@twlab/eg` in an empty project and try the README example. Update the pinned version and lockfile in [embed-eg3](https://github.com/twlab/embed-eg3), then run its build and lint checks. The legacy `wuepgg` package has a separate release history.
