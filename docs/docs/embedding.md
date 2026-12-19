---
sidebar_position: 6.1
sidebar_label: Embed the Browser
description: Add an interactive gene panel to a website with HTML, JavaScript or React.
---

import useBaseUrl from '@docusaurus/useBaseUrl';

# Embed the Browser

<a href={useBaseUrl('/downloads/embed/index.html')} target="_blank" rel="noopener noreferrer">Try the gene explorer</a> and select **TP53**, **EGFR** or **BRCA1**. Each button changes the region in the same viewer. **Find gene** opens the name search and transcript list. The link below the viewer follows the current position.

| What does your site need? | Start here |
| --- | --- |
| A public locus with the full hosted Browser | [HTML iframe](#html-iframe) |
| A gene page with its own controls and tracks | [JavaScript](#javascript) |
| A React panel or the complete Browser with menus | [React](#react) |

:::info Embedding package preview
The Browser and the embedding package have separate version numbers. The downloads on this page include the `wuepgg` 63.0.0-preview.3 package, built from the same EG3 source as the documentation. The published npm version 62.0.2 lacks these new entry points and can forward a failing BigWig URL to a proxy. Keep private and signed URLs out of that version.
:::

## Run the examples locally

The [example repository](https://github.com/twlab/embed-eg3) includes the preview package, a React gene panel, the full React Browser, plain JavaScript and a click-to-load iframe. Use Node.js 22 to run the examples. No npm account is needed.

```sh
git clone https://github.com/twlab/embed-eg3.git
cd embed-eg3
npm ci
npm run dev
```

Open the local address printed by Vite. Choose **EGFR** to change the region, then **Find gene** to search for TP53 and select a transcript. The example uses public hg38 tracks over the network.

## JavaScript

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/embed/eg3-embed.zip')} download>Download the viewer and examples (ZIP)</a>

1. Unzip the folder and upload `embed.js` and `gencode-v50-hg38.json` next to your web page. Keep the license with your copy.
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

The module includes its own runtime and styles. No React installation, sign-in or session backend is needed. The example uses public data from WashU. Omit `dataHub` and `tracks` to start with the selected assembly's default tracks.

### Connect your own results

Use the same viewer for each row in your gene table. EG3 accepts one-based, inclusive positions on a single chromosome. To show a zero-based, half-open BED interval, add one to its start and keep its end.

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

For example, this viewer draws a ruler without requesting a remote assembly or tracks.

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

## React

<a className="button button--primary margin-bottom--md" href={useBaseUrl('/downloads/embed/wuepgg-63.0.0-preview.3.tgz')} download>Download the React package (TGZ)</a>

Save the tarball in your React 18 or 19 project. Install it with `npm install ./wuepgg-63.0.0-preview.3.tgz`. The package includes TypeScript declarations and ES modules. Use a client component for interactive views. Server rendering returns a loading message until the component mounts.

For the lightweight component, copy `node_modules/wuepgg/gencode-v50-hg38.json` into your site's public directory. The same options as JavaScript work as props. The viewer keeps its styles inside a shadow root.

```jsx
import { GenomeViewer } from "wuepgg/viewer";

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

Change `position` to update the panel without remounting it. The callback also reports the initial position. Applications that use a bundler can import `createBrowser` from `"wuepgg/embed"` instead of copying `embed.js`.

### Full browser

Choose `GenomeHub` for the genome picker, track menus, alignments, 3D views, plots or screenshots. Its stylesheet is required. The package root also exports both React components.

```jsx
import { GenomeHub } from "wuepgg/browser";
import "wuepgg/style.css";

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

Each full embed starts with independent in-memory state. Explicitly reuse a `storeConfig.storeId` to share a store. Set `storeConfig={{ storeId: "my-project", enablePersistence: true }}` only if you want local session storage on the host's origin. This may store track URLs. Use `onSessionUpdate` to observe the current assembly, region and tracks. It can receive `null` before a session opens.

## HTML iframe

For a public locus, paste this HTML into a page. The iframe has its own menus, visitor preferences and network requests. The host page cannot directly read a different site's browser state.

```html
<iframe title="TP53 on hg38" loading="lazy" referrerpolicy="no-referrer"
  src="https://epigenomegateway.wustl.edu/browser/?genome=hg38&amp;position=chr17:7660000-7690000"
  style="width:100%;height:650px;border:0"></iframe>
```

The ZIP also includes `iframe.html` with a click-to-load button. See [URL parameters](url-params.md) for other public regions and data hubs.
