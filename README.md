# WashU Epigenome Browser

*(3rd generation since 2025)*

[Download Full or Basic](https://github.com/twlab/eg3/releases/latest) · [@twlab/eg on npm](https://www.npmjs.com/package/@twlab/eg) · [Embedding guide](https://epgg.github.io/embedding)

## One-minute tour

See how to find a gene, compare ENCODE tracks on the human genome, export a figure and share a view with Go Live.

https://github.com/user-attachments/assets/a461ef19-b62d-4184-a420-77fdf8f4d119

[Open the Browser](https://epigenomegateway.wustl.edu/browser/) · [English subtitles (SRT)](docs/browser-tour.srt)

## Pangenome

In the Full browser, choose **hg38 → Apps → Pangenome → Open at MICB**. Follow the [illustrated tutorial](https://github.com/twlab/eg-pangenome-demo) to compare two haplotypes across HPRC releases. The [tutorial ZIP](https://github.com/twlab/eg-pangenome-demo/releases/tag/v1.0.0) includes a small graph and matching index for local use, a scored MICB exercise and [seven narrated lessons](https://www.youtube.com/playlist?list=PLURp6cXW8gkc).

To embed a graph on a gene page, run `npm install @twlab/eg-pangenome`. The [standalone JavaScript and React viewer](https://www.npmjs.com/package/@twlab/eg-pangenome) includes an offline MICB and KIR3DL1 example. See the [embedding guide](docs/docs/embedding.md#pangenome-viewer) to link it to regular tracks.

For your own GBZ-base graph, use [gbz-pathindex](https://github.com/twlab/gbz-pathindex) to build and verify a separate `.pathindex.db` file. EG3 can open the pair from disk or over HTTPS. The indexer runs independently of the browser.

## History

### current generation since 2025

* [Access the Browser](https://epigenomegateway.wustl.edu/browser/)
* [AWS mirror](https://epigenomegateway.org/browser/)
* [Source code](https://github.com/twlab/eg3)
* [Documentation](https://epgg.github.io/)

### the 2nd generation since 2018

* [Access the Browser](https://epigenomegateway.wustl.edu/browser2022/)
* [AWS mirror](https://epigenomegateway.org/browser2022/)
* [Source code](https://github.com/lidaof/eg-react)
* [Documentation](https://eg.readthedocs.io/en/latest/)

### the 1st generation since 2010 (retired)

* The 1st generation browser is no longer online. Links made for it (`/legacy/?genome=...&datahub=...`) open in the current browser, which converts the datahub on the fly.
* [Source code](https://github.com/epgg/eg)
* [Documentation](https://wiki.wubrowse.org/)

## Run the Browser locally

Use Node.js 22.x (at least 22.12) and Yarn Classic 1.22.22. If you use nvm, run `nvm install` in the cloned repository to select Node 22. If Yarn is missing, run `corepack enable`.

```bash
git clone https://github.com/twlab/eg3.git
cd eg3
yarn install --frozen-lockfile
yarn doctor
yarn dev
```

Open the address printed by Vite, normally <http://localhost:5173/browser/>. The default configuration works without a backend. If installation fails, `node scripts/dev/doctor.mjs` checks Node, Yarn and missing direct dependencies even before the first successful install.

### Choose a quick check

| What changed | Run from the repository root |
| --- | --- |
| Genome picker logic | `yarn test:browser pickerCollections` |
| Gene search | `yarn test:tracks GeneSearchBoxBase` |
| Browser, track and developer command unit tests | `yarn test` |
| Startup and keyboard navigation in Chrome | `yarn test:ui` |
| Toolbar and settings in Chrome | `yarn test:ui tools settings` |
| Rerun settings against the same build | `yarn test:ui --reuse settings` |

The two filename filters are examples. Replace them with part of a test filename, or omit the filter to run that workspace.

Run `yarn test:ui --list` to see the groups. Each UI command builds Full once, then runs the selected groups in Chrome. Use `--reuse` only for an unchanged build. It skips compilation and example generation, so later source edits will **not** be tested. Run `yarn test:ui all` for all Full feature groups. Benchmarks, scrolling, Basic, embeds and ZIP verification have [separate checks](#continuous-integration).

Set `CHROME_PATH` if Chrome is in a nonstandard location. The `plots`, `indexed-annotations` and `vcf` groups also need Python 3 with `pysam`. Set `PYTHON` to that interpreter if it differs from `python3`.

### Releasing v65

Mirror operators can download a ready-to-serve browser ZIP and its matching checksum from [GitHub Releases](https://github.com/twlab/eg3/releases). Maintainers can [prepare a release from the tested builds](docs/browser-release.md#github-release).

Read the [v65.1.0 release notes](Version.md#6510) and use the [release checklist](docs/release-checklist.md) to test the candidate, preserve each site's settings and verify the rollout. The [official browser release guide](docs/browser-release.md) covers local preparation, publishing to both hosts and recovery. The [editable WashU GenomeHub catalog](https://github.com/twlab/eg3-genomes) has a separate publication workflow.

### Running a mirror

Choose **Full** for a general-purpose mirror. It loads the pangenome viewer, 3D and dynamic renderers on demand. **Basic** omits the graph viewer, 3D, animation and movie export for a smaller distribution. Both keep standard tracks visible in mixed hubs.

In both mirror builds, the browser downloads the Tracks, Apps and Share panels on first use. The Hi-C and VCF readers load when a track needs them. Keep the complete `assets/` directory when deploying, including the files for features you rarely open. Existing tabs may still request assets from the previous release.

Run one command from the repository root in a clean Git checkout with dependencies installed.

| Output | Command |
| --- | --- |
| Full mirror | `yarn package:browser` |
| Basic mirror | `yarn package:browser --basic` |
| Basic mirror and separate JavaScript viewer | `yarn package:basic` |

Each mirror build writes a ZIP and SHA-256 checksum to `dist/`. The ZIP omits `browser/config.json`. See [Build and deploy](docs/docs/installation.md#build-and-deploy) to test the archive locally or switch editions.

The default `eg-browser/public/config.json` contains `{}`. A static mirror supports local autosave, session switching, session and datahub downloads, JSON import and full Share links without a backend. Preserve your site's `config.json` alongside `index.html` when upgrading.

For a new mirror, follow the [AWS console guide](docs/docs/aws-mirror.mdx) and [download the CloudFormation template](docs/static/downloads/eg3-mirror.yaml) to enable email sign-in and online sessions. The stack produces your site's `config.json`. You can complete setup without a terminal.

The [optional AWS SAM stack](backend/README.md) offers guest sessions, optional Cognito sign-in and an independent TinyURL proxy. Enable the features you need in the stack and in [the mirror configuration](docs/docs/installation.md#optional-settings). Anyone with a [guest session link](docs/docs/use-the-browser/manage-sessions.md#save-online) can open and update the shared view. Guest links expire 90 days after creation. Signed-in users can [manage private sessions](docs/docs/use-the-browser/manage-sessions.md#my-sessions) with revocable view or edit links. These sessions expire 365 days after the last owner save. Existing Firebase sites can keep their current provider or [open old bundles read-only during a switch to AWS](docs/docs/installation.md#read-old-links-after-switching-to-aws).

With [Go Live](docs/docs/use-the-browser/share-settings-help.md#go-live) enabled, guests and signed-in users can share a region, visible highlights and selected tracks for up to four hours. Anyone with the viewer link can follow without signing in. A signed-in host can also [collaborate on tracks](docs/docs/use-the-browser/share-settings-help.md#collaborate-on-tracks) with approved editors. [Enable Go Live on a mirror](docs/docs/installation.md#go-live) with `EnableLive` and `features.goLive`. Both default to off.

### Browser layout and shortcuts

The standalone browser and embedded viewers use the same Classic layout. In narrow windows and embeds, the navigation buttons move into the menu beside the coordinates.

Click the displayed coordinates to search by gene, SNP or region. **Help → Keyboard shortcuts** lists the controls. Use **Alt+Z** and **Alt+X** to pan, **Alt+I** and **Alt+O** to zoom, and **Esc** to close an open panel.

**Share** creates a link to the current view. Anyone with the link can read the included track URLs. Local file tracks and composites that depend on them are omitted. Recipients need the same custom genome installed when applicable. Where available, **Create TinyURL** sends the full view link through the site's link service to TinyURL only when selected. Use it only for public data.

### Reproduce a local custom genome workflow

On **Choose a genome → [Try a project](docs/docs/use-the-browser/pick-genome.md#try-a-project)**, open the complete budding yeast genome or fruit fly chromosome 4 with DNA and searchable genes. [Rebuild the examples](scripts/genome-examples/README.md) to compare the results against the original FASTA and GTF files.

[Try the downloadable example](docs/docs/use-the-browser/custom-genome-example.md) to compare two isoforms and the same 75 bases from a GTF, a GFF3 and a saved project. [Run the benchmarks](scripts/benchmarks/README.md) to measure FASTA preparation, sequence retrieval and gene search in Chrome. The large files are generated locally only for the full benchmark.

### Continuous integration

GitHub Actions runs four [CI jobs](.github/workflows/ci.yml) in parallel on every pull request targeting `main` and every push to `main`. The combined **Tests, types and builds** check requires all four to pass.

| Job | What it checks |
| --- | --- |
| Unit tests and types | Backend, conversion and release tools, GenomeHub, track and browser tests, and the TypeScript comparison with the base revision |
| Full browser | Full build, benchmark, real genome imports, browser features and ZIP verification |
| Basic browser and viewer | Basic build, standalone viewer, supported tracks and ZIP verification |
| Guide and embedded browser | Local and published guide builds, downloads and packaged browser examples |

Each job has its own checkout. Each browser job tests the files it packaged and compares them with its ZIP. Full runs up to two independent Chrome checks at once, with the benchmark and scrolling check running separately. The RGB peak and indexed annotation scripts test both editions by default. Pass `--full` or `--basic` to either script to reproduce just one job's check.

<details>
<summary>Reproduce the CI jobs locally</summary>

Run these commands from the repository root after the frozen install. The refBed tools also use Python 3 with `pysam`.

```bash
node --test backend/test/*.test.mjs
"${PYTHON:-python3}" -B -m unittest discover -s scripts
"${PYTHON:-python3}" -B scripts/package_refbed.py --check
node --test scripts/genomehub.test.mjs scripts/genark.test.mjs
node --test scripts/release/*.test.mjs
yarn workspace wuepgg3-track typecheck
yarn test
yarn package:browser
node --test scripts/benchmarks/*.test.mjs
node scripts/benchmarks/run.mjs
node scripts/genome-examples/build.mjs
node --test scripts/genome-examples/data.test.mjs
yarn test:ui --reuse all
node scripts/check-many-tracks.mjs
node scripts/verify-browser.mjs
yarn package:basic
node scripts/check-basic.mjs
node scripts/check-rgbpeak.mjs --basic
node scripts/check-indexed-annotations.mjs --basic
node scripts/check-hic.mjs --basic
node scripts/check-vcf.mjs --basic
node scripts/check-interactions.mjs --basic
node scripts/verify-browser.mjs --basic
yarn workspace eg3-docs build
yarn test:embed
yarn test:pangenome --linked
node scripts/genome-examples/check-guide.mjs
yarn workspace eg3-docs build:site
node scripts/genome-examples/check-guide.mjs
```

</details>

The startup check reports the JavaScript requested on startup for the genome picker and hg38. It sums the gzip size of each distinct script in the production build, excluding assembly data, styles and images. The Hi-C and VCF checks use synthetic files and exercise both local and remote tracks.

The many-track check opens 48 local bedGraph files in Chrome and checks that a pan followed by a resize keeps labels aligned and that undoing and redoing a reorder reuses the loaded tracks. It exports a selected row below the viewport to SVG. It also checks that finished rows have no loading animations and that panning leaves individual border styles alone.

To compare larger sessions locally, run `node scripts/check-many-tracks.mjs --measure eg-browser/dist 240`. Substitute another build directory to test a previous release with the same synthetic signals. The script reports Chrome main-thread work during 48 animation frames, idle loaders and border style changes. Compare several runs on the same machine. These timings exclude file loading and network latency. CI checks behavior without a timing threshold.

The track type check must pass. The browser's stricter check includes imported source from `eg-tracks`. CI reports the counts for each workspace separately so that remaining diagnostics in the track renderer are easy to distinguish from errors in the browser UI. CI compares the browser against the PR base or the revision before the push, using each revision's own locked dependencies. It fails on new errors, including extra occurrences of an existing error in the same file. Moving a line within a file is fine. Renaming a file or changing an error message can count as a new error.

To reproduce the comparison, install dependencies in a separate checkout of the base revision and run `node .github/scripts/check-browser-types.mjs /path/to/base-checkout` from the current checkout. To see all browser diagnostics, run `yarn workspace eg-next tsc --noEmit -p tsconfig.app.json`.

CI tests the checkout. The [documentation workflow](docs/README.md#publishing) checks the latest successful main build hourly. Browser and npm releases remain manual. When updating an action, add its new commit to the repository's Actions allowlist before changing the pinned SHA in `.github/workflows/ci.yml`.

### Updating dependencies

Edit the relevant workspace manifest, run `yarn install` at the repository root and review `yarn.lock`. With Yarn Classic, `yarn workspace … add` can drop root overrides from the lockfile. Run the root install again before committing if you used that command.

The root `resolutions` keep Vitest on the same Vite version as both workspaces and select patched versions of indirect dependencies. Revisit each override when upgrading its parent. Test the docs build and development server after changes to Tinypool, SockJS or the webpack plugins. The Firestore override affects its Node gRPC dependency.

Yarn warns about three intentional overrides in the guide. SockJS uses `uuid.v4` from `uuid` 11. The selector and SVG tools use `css-what` 8. Cheerio and its HTML adapter still request `parse5` 7, so the Cheerio override selects [the patched parser](https://github.com/advisories/GHSA-wp8c-jm64-5g84) for both. The Markdown pipeline uses `hast-util-raw` 9.2.2, which already supports `parse5` 8.

Cheerio loads the ES module through CommonJS. Use [Node.js 22.12 or later in the 22 series](https://nodejs.org/en/blog/release/v22.12.0) for this to work by default. After changing an override, test the [development server and both guide builds](docs/README.md#preview-a-change).

The track readers use the `buffer` package in the browser. Keep it as a direct dependency of `eg-tracks` when changing build plugins. Test both the standalone and embedded builds with the commands above.

Import Lodash methods separately, e.g. `import groupBy from "lodash/groupBy"`. The site and embed builds check the generated JavaScript, including workers, for the full Lodash library.

Screenshot PDF export draws SVG with `svg2pdf.js` and jsPDF. The production builds omit the optional converters for jsPDF's `html()` and `addSvgAsImage()`. If you upgrade jsPDF or need either method, review [the build plugin](eg-browser/scripts/pdfExportOnly.mjs) and its tests. The Full and Basic browser checks cover both vector figures and inline images with selectable text.

See [Run your own copy](https://epgg.github.io/installation) in the documentation for building, deploying and settings.

## Embed EG3 on a website

Use an [HTML iframe](docs/docs/embedding.md#html-iframe) to display a public locus with no installation. For a gene panel you control, install the embedding package in your JavaScript or React project.

```sh
npm install @twlab/eg
```

With a bundler, put `<div id="viewer"></div>` in your page and run this module after the element exists.

```js
import { createBrowser } from "@twlab/eg/embed";

async function start() {
  const viewer = await createBrowser(document.getElementById("viewer"), {
    genomeName: "hg38",
    viewRegion: "chr17:7660000-7690000",
  });
  console.log(viewer.getView());
}

start().catch(console.error);
```

For React, import `GenomeViewer` from `@twlab/eg/viewer` for the gene panel or `GenomeHub` from `@twlab/eg/browser` with `@twlab/eg/style.css` for the full Browser. See the [embedding guide](docs/docs/embedding.md) for the downloadable package, standalone JavaScript, GENCODE v50 gene search and [runnable examples](https://github.com/twlab/embed-eg3).

With [@twlab/eg 64.2.0](https://www.npmjs.com/package/@twlab/eg/v/64.2.0) or later, [open a hosted assembly or a local project ZIP](docs/docs/embedding.md#custom-genomes-in-a-panel) in a JavaScript or React panel. Use `genomeUrl` for one exported GenomeHub assembly or load `@twlab/eg/project` on demand for a local file. [Try the yeast and fly examples](https://epgg.github.io/use-the-browser/real-genomes) to search genes, compare transcripts and read DNA.

For pages without animation, use the lighter Basic viewers. Import `createBrowser` from `@twlab/eg/embed/basic` or `GenomeViewer` from `@twlab/eg/viewer/basic`. These paths require 64.1.0 or later. For plain HTML, [download the Basic example](https://epgg.github.io/embedding#basic-javascript-viewer) or [build it from source](docs/docs/embedding.md#basic-javascript-viewer).

When redistributing the viewer, include `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` from the package or standalone ZIP.

**Upgrading from `wuepgg`?** Follow the [migration guide](docs/docs/installation.md#existing-react-installations-on-6202). Keep private or signed URLs out of `wuepgg` 62.0.2, which may forward failed BigWig requests to a proxy.

From a checkout with dependencies installed, run `yarn package:embed` to create the standalone ZIP and npm tarball in `docs/static/downloads/embed/`. Run `yarn test:embed` with Google Chrome installed, or set `CHROME_PATH` to a Chromium executable. It exercises the actual downloads against synthetic data without contacting track hosts. Neither command publishes to npm. See the [release checklist](eg-browser/embed/RELEASING.md) for the manual publish step.

## Questions or feedbacks?

* Please submit an [issue request](https://github.com/twlab/eg3/issues). We'll try to get back to you asap.

## Community

* Talk to us? Welcome to join our [Discord server](https://discord.gg/2PHxAEJFf7) for some discussion.
