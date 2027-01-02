---
sidebar_position: 6.1
sidebar_label: Embed the Browser
description: Add an interactive gene panel to a website with HTML, JavaScript or React.
---

import useBaseUrl from '@docusaurus/useBaseUrl';
import EmbedDownload, { ProjectExample } from '@site/src/components/EmbedDownload';

# Embed the Browser

<a href={useBaseUrl('/downloads/embed/index.html')} target="_blank" rel="noopener noreferrer">Try the gene explorer</a> and select **TP53**, **EGFR** or **BRCA1**. Each button changes the region in the same viewer. **Find gene** opens the name search and transcript list. The link below the viewer follows the current position.

| What does your site need? | Start here |
| --- | --- |
| A public locus with the full hosted Browser | [HTML iframe](#html-iframe) |
| A gene page with its own controls and tracks | [JavaScript](#javascript) |
| A smaller gene panel without animation | [Basic JavaScript and React viewers](#basic-javascript-viewer) |
| A hosted custom assembly or a visitor’s local genome ZIP | [Custom genomes in a panel](#custom-genomes-in-a-panel) (64.2.0+) |
| A standalone or linked haplotype comparison | [Pangenome viewer](#pangenome-viewer) |
| A React panel or the complete Browser with menus | [React](#react) |

## Install the package

For a JavaScript project with a bundler or a React app, run this in the project directory.

```sh
npm install @twlab/eg
```

<EmbedDownload />

The package includes ES modules and TypeScript declarations. For a plain HTML page, skip npm and use the [Basic ZIP](#basic-javascript-viewer), [standard ZIP](#without-a-bundler) or [iframe](#html-iframe).

When redistributing the viewer, include `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` from the package or standalone ZIP.

:::warning Upgrading from wuepgg
The old `wuepgg` 62.0.2 package can forward a failed BigWig request, including its query parameters, to a proxy. Keep private and signed URLs out of that version. [Move an existing React app to @twlab/eg](installation.md#existing-react-installations-on-6202).
:::

## Run the examples locally

The [example repository](https://github.com/twlab/embed-eg3) demonstrates a React gene panel, the full React Browser, plain JavaScript and a click-to-load iframe. Use Node.js 22 to run the examples with their pinned dependencies. No npm account is needed.

```sh
git clone https://github.com/twlab/embed-eg3.git
cd embed-eg3
npm ci
npm run dev
```

Open the local address printed by Vite. Choose **EGFR** to change the region, then **Find gene** to search for TP53 and select a transcript. The example uses public hg38 tracks over the network.

## JavaScript

### With a bundler

[Install the package](#install-the-package) and add `<div id="viewer"></div>` to your page. In your application's JavaScript module, run this after the container exists. It opens TP53 on hg38 with the assembly's default tracks.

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

To show the searchable GENCODE v50 example, copy `node_modules/@twlab/eg/gencode-v50-hg38.json` to the root of your site's public directory and add `dataHub: "/gencode-v50-hg38.json"` to the options. The viewer adds a ruler and shows the tracks marked for display in the hub.

### Without a bundler

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/embed/eg3-embed.zip')} download>Download the standard viewer and examples (ZIP)</a>

1. Unzip the folder and upload `embed.js` and `gencode-v50-hg38.json` next to your web page. Keep `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` with your copy.
2. Paste the following into the page where the tracks should appear.
3. Visit the page over HTTPS or localhost. Choose **Show EGFR** to test a region change. For a local preview, run `python3 -m http.server 8000` in the extracted folder and open [localhost:8000](http://localhost:8000/). Opening `index.html` as a local file can block module and hub requests.

```html
<button id="egfr" disabled>Show EGFR</button>
<div id="viewer"></div>
<script type="module">
  import { createBrowser } from "./embed.js";

  const viewer = await createBrowser(document.querySelector("#viewer"), {
    genomeName: "hg38",
    viewRegion: "chr17:7660000-7690000",
    dataHub: "./gencode-v50-hg38.json",
  });
  const button = document.querySelector("#egfr");
  button.disabled = false;
  button.onclick = () => viewer.setRegion("chr7:55000000-55220000");
</script>
```

The JavaScript viewer includes its own runtime and styles. It needs no separate React installation, sign-in or session backend. Both examples use public data from WashU. Omit `dataHub` and `tracks` to use the selected assembly's default tracks.

### Basic JavaScript viewer

Use **Basic** for a gene database that needs search, navigation and standard tracks such as refBed and bigWig. The standard JavaScript viewer bundles the animation renderer into its single file. Basic omits that code. Both use the same `createBrowser` API and keep drawing supported rows when a hub also contains a track they cannot display.

**JavaScript and React projects** can use the following imports with `@twlab/eg` 64.1.0 or later. Check your installed version with `npm ls @twlab/eg`. For hosted assemblies or local genome projects, upgrade to 64.2.0 or later with `npm install @twlab/eg@^64.2.0`.

| Your application | Replace the standard import with |
| --- | --- |
| JavaScript | `import { createBrowser } from "@twlab/eg/embed/basic"` |
| React | `import { GenomeViewer } from "@twlab/eg/viewer/basic"` |

Keep the same options, callbacks and React props. Choose one viewer per panel. The package includes both variants, and a direct Basic import leaves the standard renderer out of your page bundle.

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/embed/eg3-embed-basic.zip')} download>Download the Basic viewer and example (ZIP)</a>

**Without a bundler**, the ZIP includes a working hg38 gene page, the viewer, TypeScript declarations and licenses. The Basic JavaScript module is about 500 kB when served with gzip compression.

1. Extract `eg3-embed-basic.zip`. Run `python3 -m http.server 8000 --bind 127.0.0.1` in the extracted folder. Visit [localhost:8000](http://localhost:8000/) and select **EGFR** to test navigation. The example reads public annotations over the network.
2. Copy `embed.js`, `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` to your site. TypeScript users can put `embed.d.ts` and `api.d.ts` next to the module. Copy `gencode-v50-hg38.json` if using the example hub.
3. Use the [HTML example above](#without-a-bundler). For a project that already imports `@twlab/eg/embed`, change the import to `import { createBrowser } from "./embed.js"` with the path to your local copy. Keep your existing options and event handlers.

To build your own ZIP from the [EG3 source](installation.md#run-the-browser-locally), run `yarn package:embed --basic` from the repository root after installing dependencies. The result is `dist/eg3-embed-basic.zip`.

To enable dynamic tracks later, switch to the standard JavaScript module and its matching notices. For linked 3D views and genome alignments, use the [full React Browser](#full-browser) or a [Full mirror](installation.md#build-and-deploy). To build a mirror and Basic viewer together, see [Basic builds](installation.md#basic-builds).

### Connect your own results

Keep the same viewer for each row in your gene table. Add this code inside `start()` after creating `viewer`, or after the `await` in the HTML example. EG3 accepts one-based, inclusive positions on a single chromosome. To show a zero-based, half-open BED interval, add one to its start and keep its end.

```js
function openResult({ chrom, start, end }) {
  viewer.setRegion(chrom + ":" + (start + 1) + "-" + end);
}

const stop = viewer.on("regionChange", ({ genomeName, viewRegion }) => {
  document.title = genomeName + " · " + viewRegion;
});
```

| Method | Behavior |
| --- | --- |
| `await createBrowser(element, options)` | Resolves when the assembly and any requested hub are ready. Track rows finish loading independently. Catch setup errors in the host page. |
| `viewer.getView()` | Returns the current `genomeName` and `viewRegion`. |
| `viewer.setRegion(position)` | Updates the existing viewer. Invalid coordinates throw a range error and preserve the last valid view. |
| `viewer.on("regionChange", callback)` | Subscribes to changes from navigation, gene search or your application. Call the returned function to unsubscribe. Repeating the current position emits no event. |
| `viewer.setTracks(array)` | Replaces all rows and cancels a pending hub load. An empty array clears the panel. |
| `await viewer.loadHub(url)` | Replaces the previous hub rows while keeping explicit inline tracks. A failed update leaves the working tracks in place. A superseded request rejects with an abort error. |
| `viewer.destroy()` | Unmounts this viewer and removes its listeners. Call this before reusing its container. To cancel during startup, pass an `AbortSignal` as `signal`. |

### Choose tracks and assemblies

- **Tracks** — Supply a `tracks` array of [track definitions](datahub/datahub.md), a `dataHub` URL, or both. A hub displays rows marked `"showOnHubLoad": true`. The small viewer supplies a ruler when you use a hub without inline tracks. Use `tracks: []` if the hub provides its own ruler.
- **Gene search** — Add a [searchable refBed](tracks/searchable-refbed.md) with `options.searchIndex` or an indexed bigGenePred track. The lightweight viewer waits until **Find gene** opens to request a name index. Choose a source tab, select a name and then a transcript. For a custom Tabix coordinate index, use `indexUrl`.
- **File hosting** — Relative URLs in a hub resolve from the hub file. File servers must support [CORS and range reads](tracks/file-tracks.md#configure-your-web-server-to-enable-cors). Failed tracks have a retry action. Supply `onTrackError: ({ name, message }) => ...` to display the error in your site too.
- **Controls** — Set `showNavigation: false` to use only your site's controls. Omit `windowWidth` for automatic sizing. A numeric `windowWidth` sets the plot width, excluding the label column.
- **Assemblies** — By default the viewer loads the [WashU catalog](genomehub.md) index and just the selected assembly. Set `catalogUrl` to your own HTTPS catalog ending in `/index.json`, or pass a genome JSON object as `customGenome` to skip both requests. For a self-contained site, supply your own tracks and indexes too.
- **UCSC GenArk** — When your catalog [enables GenArk](genomehub.md#genark-directory), the lightweight viewer also accepts versioned accessions such as `genomeName: "GCF_002007445.2"`. An accession outside the site list requires the selected assembly’s hub and chromosome sizes. [Pinned HPRC accessions](genomehub.md#hprc) skip the UCSC directory download. Other unlisted accessions require the directory. Site definitions take precedence.

For example, replace the `createBrowser` call inside `start()` with this configuration to draw a ruler without requesting a remote assembly or tracks.

```js
const viewer = await createBrowser(document.querySelector("#viewer"), {
  genomeName: "lab_v1",
  customGenome: {
    id: "lab_v1",
    chromosomes: [{ name: "scaffold-1", length: 100000 }],
    defaultRegion: "scaffold-1:1-5000",
  },
  tracks: [{ type: "ruler", name: "Ruler" }],
});
```

## Custom genomes in a panel

<ProjectExample />

Use `@twlab/eg` 64.2.0 or later with either the standard or Basic viewer. Pass `genomeUrl` when your site hosts an assembly. For a visitor’s project ZIP, load `@twlab/eg/project` after they choose a file. This keeps the ZIP reader out of pages that only use hosted data. The full Browser and iframe have their own controls for adding a custom genome.

### Open one hosted assembly

[Export a GenomeHub](genomehub.md#export-from-browser), extract it and publish its files in the folder you chose. Click **Copy assembly URL**. Use the address ending in `demo-v1.json` below, replacing the example address with yours. The panel reads that file directly and skips the catalog and picker.

```js
import { createBrowser } from "@twlab/eg/embed/basic";

async function openAssembly(element) {
  const viewer = await createBrowser(element, {
    genomeUrl: "https://data.example.org/genomes/demo-v1/demo-v1.json",
  });
  return viewer;
}
```

In React, use `<GenomeViewer genomeUrl={url} />`. The JSON supplies the assembly ID, opening region, default tracks and search indexes. Optionally pass `genomeName` to require a matching ID. Use `genomeUrl` alone as the source. Combining it with `catalogUrl` or `customGenome` fails.

Use a trusted public HTTPS file with no credentials, query, fragment or redirect. Relative paths resolve against your page. Local development also accepts HTTP on localhost. Use absolute data URLs in your assembly as the export does. The viewer reads the files from their hosts, which must [allow CORS and byte ranges](tracks/file-tracks.md#configure-your-web-server-to-enable-cors).

### Open a local project

Use the original [Local project ZIP](use-the-browser/pick-genome.md#genome-project) from **Tracks → Save Genome Project**. Add `<input type="file" accept=".zip" id="project">` and an empty `<div id="viewer"></div>` to the page. The example imports the optional reader only after the visitor picks a file.

```js
import { createBrowser } from "@twlab/eg/embed/basic";

let viewer;
const input = document.querySelector("#project");
input.onchange = async () => {
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  try {
    const { openGenomeProject } = await import("@twlab/eg/project");
    const options = await openGenomeProject(file);
    viewer?.destroy();
    viewer = await createBrowser(document.querySelector("#viewer"), options);
  } catch (error) {
    console.error(error.message);
  } finally {
    input.disabled = false;
    input.value = "";
  }
};
```

For TypeScript, `ViewerInput` covers both forms. `ViewerOptions` remains the interface for named assemblies, including the options returned by `openGenomeProject`.

For React, store the returned options in state and render `<GenomeViewer {...options} />`. Pass `{ signal }` as the second argument to `openGenomeProject` to cancel a pending read. For plain HTML, see `project.html` in the standard viewer ZIP. You can use its `project.js` beside either version of `embed.js`.

Try **Explore here** on the [yeast and fly examples](use-the-browser/real-genomes.md), then download a **Project ZIP** and open it in your own panel. Compare the transcript list and reference bases with the same example in the guide.

The reader checks the project in a worker, restores the saved region and searchable refBed files, and uses only DNA included in the ZIP. It skips saved external FASTA links. A project can contain up to 100 gene tracks and 256 MiB of files. Keep the ZIP intact. A GenomeHub export is for static hosting and uses a different format.

The viewer does not upload the project or save it across reloads. A host page can still access the files a visitor selects. Only open private data on a site you trust. Keep the returned options in memory because they contain live `File` objects.

### Read indexed DNA

Zoom in to see bases on the ruler. With a hosted `publicFasta` or a project containing a reference, JavaScript can also call `await viewer.getSequence("ctgA:11-85")` for the 75 bases shown in the example. Omit the region to read the current view. This uses one-based inclusive coordinates and preserves letter case. Reading a sequence leaves the current view unchanged.

The viewer opens the FASTA index on demand. Supply a `.fai` for plain FASTA and both `.fai` and `.gzi` for BGZF. For a local reference outside a ZIP, set `reference: { fasta, index, gzi }` using selected files and omit `gzi` for plain FASTA. Local files take precedence. The method rejects if no indexed FASTA is attached, the interval is invalid, or the request exceeds 1,000,000 bases. Call `viewer.destroy()` to stop pending reads when leaving the page.

## React

Use [@twlab/eg](#install-the-package) with matching versions of `react` and `react-dom` (18 or 19). For a new React 19 project that lacks these dependencies, run `npm install react@19 react-dom@19`. Render interactive views in a client component. Server rendering returns a loading message until the component mounts.

### Gene panel

Copy `node_modules/@twlab/eg/gencode-v50-hg38.json` to your site's public directory so it is available at `/gencode-v50-hg38.json`. The component accepts the JavaScript viewer options as props and keeps its styles inside a shadow root.

```jsx
"use client";

import { GenomeViewer } from "@twlab/eg/viewer";

export default function GenePanel({ position = "chr17:7660000-7690000" }) {
  return (
    <GenomeViewer
      genomeName="hg38"
      viewRegion={position}
      dataHub="/gencode-v50-hg38.json"
      onRegionChange={({ viewRegion }) => console.log(viewRegion)}
    />
  );
}
```

Change `position` to update the panel without remounting it. The callback also reports the initial position. To start with default tracks and skip the JSON file, omit `dataHub`.

### Full browser

Choose `GenomeHub` for the genome picker, track menus, alignments, plots or screenshots. Import its stylesheet once. This example uses the same public hub file as the gene panel.

```jsx
"use client";

import { GenomeHub } from "@twlab/eg/browser";
import "@twlab/eg/style.css";

export default function FullBrowser() {
  return (
    <GenomeHub
      genomeName="hg38"
      viewRegion="chr17:7660000-7690000"
      tracks={[{ type: "ruler", name: "Ruler" }]}
      dataHub="/gencode-v50-hg38.json"
      height={600}
      showNavBar={true}
      onSessionUpdate={session => console.log(session?.viewRegion)}
    />
  );
}
```

To show the picker, render `<GenomeHub height={600} />` without a genome, position or tracks. The full component uses the built-in genomes. Use the [gene panel](#gene-panel) for `catalogUrl`, `customGenome` and on-demand GenArk accessions. For 3D tracks, load [3Dmol](https://github.com/twlab/eg3/blob/main/eg-browser/public/3Dmol-min.js) on the host page so `window.$3Dmol` is available before opening a 3D view.

Each full embed starts with independent in-memory state. Explicitly reuse a `storeConfig.storeId` to share a store. Set `storeConfig={{ storeId: "my-project", enablePersistence: true }}` only if you want local session storage on the host's origin. This may store track URLs. Use `onSessionUpdate` to observe the current assembly, region and tracks. It can receive `null` before a session opens.

To hide the credits and Terms of Use footer in `@twlab/eg` 64.2.0, set `showDisclosure={false}` on `GenomeHub`. Current source builds hide it by default. Set `showDisclosure={true}` to show it.

## Pangenome viewer

A gene database can put an interactive graph beside its own results. <a href={useBaseUrl('/downloads/eg-pangenome/index.html')} target="_blank" rel="noopener noreferrer">Try the MICB comparison</a>. Select **KIR3DL1**, then **Sequence**. Watch the current region below the graph change with the viewer.

The optional [`@twlab/eg-pangenome`](https://www.npmjs.com/package/@twlab/eg-pangenome) package runs on its own. Install `@twlab/eg` too if you want to synchronize the graph with regular tracks. For more about how to read the paths and overlays, see [Pangenome](./use-the-browser/apps.md#pangenome).

<a className="button button--primary margin-right--sm" href={useBaseUrl('/downloads/eg-pangenome/eg3-pangenome.zip')}>Download HTML example</a> <a className="button button--secondary" href={useBaseUrl('/downloads/eg-pangenome/eg-pangenome.tgz')}>Download package</a>

**JavaScript with npm.** Install the viewer in your project.

```sh
npm install @twlab/eg-pangenome
```

For a reproducible example, install `@twlab/eg-pangenome@0.1.0`. The downloadable package above is a build from the guide’s source revision. You can install that build locally with `npm install ./eg-pangenome.tgz`.

Add `<div id="graph"></div>` and run the following in a client-side module after the page creates the element.

```js
import { createPangenome } from "@twlab/eg-pangenome";

const graph = createPangenome(document.querySelector("#graph"), {
  mode: "tube",
  onChange: view => console.log(view.position)
});
await graph.ready;
```

Call `graph.destroy()` when removing the panel. For an on-demand comparison, import the viewer inside your click handler with `const { createPangenome } = await import("@twlab/eg-pangenome")`.

**HTML.** Extract the ZIP and serve the folder over HTTP or HTTPS. For your own page, put `index.js` next to your HTML, keep the license and notices, and add the following.

```html
<div id="graph"></div>
<script type="module">
  import { createPangenome } from "./index.js";
  const graph = createPangenome(document.querySelector("#graph"), {
    mode: "tube",
    onChange: view => console.log(view.position)
  });
  await graph.ready;
</script>
```

The module includes the HPRC release 1 examples at MICB and KIR3DL1. They require no external data requests. To fetch the larger HPRC v2.1 graph on demand, pass `graph: "hprc-2.1"` and `assembly: "hg38"`. This requests a public catalog, graph and path index. Built-in signals can contact additional data hosts.

**React.** The same package includes a component for React 18 and 19. If the initial request fails, change its `key` to retry after fixing the cause.

```jsx
import { PangenomeViewer } from "@twlab/eg-pangenome/react";

export function Comparison({ savedView }) {
  return <PangenomeViewer view={savedView ?? { mode: "tube" }} />;
}
```

To reopen a [saved built-in comparison](./use-the-browser/manage-sessions.md#save-a-pangenome-comparison), pass the session’s `pangenome` object as `savedView`. In JavaScript, pass it as the second argument to `createPangenome`. Use `graph.getView()` to save the current settings or `graph.getLink()` to open just that comparison in the Full Browser. These exclude custom URLs, files and regular browser tracks.

### Link a graph to regular tracks

In a bundled app with both packages installed, add two empty elements with IDs `tracks` and `graph`. This example keeps the one-based, inclusive hg38 interval in sync in both directions. Navigating outside the two example regions requires a graph with broader coverage.

```js
import { createBrowser } from "@twlab/eg/embed/basic";
import { createPangenome } from "@twlab/eg-pangenome";

const tracks = await createBrowser(document.querySelector("#tracks"), {
  genomeName: "hg38", viewRegion: "chr6:31502001-31505200"
});
const graph = createPangenome(document.querySelector("#graph"), {
  position: tracks.getView().viewRegion,
  onChange: ({ position }) => tracks.setRegion(position)
});
await graph.ready;
const unsubscribe = tracks.on("regionChange", ({ viewRegion }) => {
  graph.setRegion(viewRegion);
});
```

Call `unsubscribe()`, `graph.destroy()` and `tracks.destroy()` before removing the page. Both viewers ignore a repeated position. The <a href={useBaseUrl('/downloads/eg-pangenome/README.md')}>package README</a> covers events, data access and errors.

## HTML iframe

For a public locus, paste this HTML into a page. No package installation or additional script is required. The iframe has its own menus, visitor preferences and network requests. The host page cannot directly read a different site's browser state.

```html
<iframe title="TP53 on hg38" loading="lazy" referrerpolicy="no-referrer"
  src="https://epigenomegateway.wustl.edu/browser/?genome=hg38&amp;position=chr17:7660000-7690000"
  style="width:100%;height:650px;border:0"></iframe>
```

Starting with Browser v64.8.0, the iframe leaves out the site footer. Opening the same URL in a separate tab shows the footer and its [Terms of Use](https://github.com/twlab/eg3/blob/main/LICENSE.txt) link.

The [standard viewer ZIP](#without-a-bundler) also includes `iframe.html` with a click-to-load button. See [URL parameters](url-params.md) for other public regions and data hubs.
