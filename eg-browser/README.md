# WashU Epigenome Browser

This workspace builds the full website and the embeddable Browser. Run the commands below from the repository root using Node.js 22 and Yarn Classic.

## Embed a browser in a site

Start with [twlab/embed-eg3](https://github.com/twlab/embed-eg3) for a runnable example, or follow the [embedding guide](../docs/docs/embedding.md) for HTML, JavaScript and React. The [package README](embed/README.md) describes the files that ship with the preview.

To build the preview from this checkout and test it with Chrome, run

```sh
yarn install --frozen-lockfile
yarn package:embed
yarn test:embed
```

The ZIP, package tarball and standalone example are written to `docs/static/downloads/embed/`. Set `CHROME_PATH` if you use a separate Chromium executable. The package command runs locally and does not publish to npm.

## Develop the website

```sh
yarn install --frozen-lockfile
yarn workspace eg-next dev
```

Run `yarn workspace eg-next test` for the browser tests and `yarn workspace eg-next build` for a production build. See the [repository README](../README.md) for configuration, mirrors and releases.
