# WashU Epigenome Browser

Add an interactive genome view to a gene page, results table or React application. Pick a locus with your own controls or include the full Browser with its track menus and search tools.

```sh
npm install @twlab/eg
```

| Your page | Entry point | Requirements |
| --- | --- | --- |
| JavaScript with a bundler | `createBrowser` from `@twlab/eg/embed` | Includes its own runtime and styles |
| React gene panel | `GenomeViewer` from `@twlab/eg/viewer` | React and React DOM 18 or 19 |
| Full React Browser | `GenomeHub` from `@twlab/eg/browser` | React and React DOM 18 or 19, plus `@twlab/eg/style.css` |

For a page that needs ordinary tracks and gene search, use the **Basic** variant of either viewer. Append `/basic` to the import path and keep the same options and event handlers. Basic omits the animation renderer and marks unavailable tracks in mixed hubs. Each import loads only its own viewer. The npm archive contains both variants.

| Basic viewer | Import |
| --- | --- |
| JavaScript | `import { createBrowser } from "@twlab/eg/embed/basic"` |
| React | `import { GenomeViewer } from "@twlab/eg/viewer/basic"` |

Use the standard viewers above for dynamic tracks. For linked 3D views or genome alignments, use the [full Browser](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md#full-browser).

## JavaScript

Place `<div id="viewer"></div>` on your page. In a client-side module, open the human TP53 locus and connect an optional button to a second region.

```js
import { createBrowser } from "@twlab/eg/embed";

async function start() {
  const viewer = await createBrowser(document.querySelector("#viewer"), {
    genomeName: "hg38",
    viewRegion: "chr17:7660000-7690000",
  });

  const stop = viewer.on("regionChange", ({ viewRegion }) => console.log(viewRegion));
  const button = document.querySelector("#egfr");
  const showEGFR = () => viewer.setRegion("chr7:55000000-55220000");
  button?.addEventListener("click", showEGFR);

  return () => {
    button?.removeEventListener("click", showEGFR);
    stop();
    viewer.destroy();
  };
}

start().catch(console.error);
```

The browser uses one-based, inclusive coordinates. Use `viewer.getView()` to read the current region, `viewer.setTracks([...])` to replace the track list, or `await viewer.loadHub(url)` to load a data hub. For a page with client-side navigation, save the cleanup function returned by `await start()` and call it before reusing the container.

## Hosted assemblies and local genome projects

Both JavaScript and React viewers, including Basic, can open a single [GenomeHub assembly](https://github.com/twlab/eg3/blob/main/docs/docs/genomehub.md#export-from-browser). Use **Copy assembly URL** after publishing the extracted GenomeHub. The viewer opens its default region and tracks and enables **Find gene** for indexed annotations.

```js
import { createBrowser } from "@twlab/eg/embed/basic";

async function openAssembly(element) {
  return createBrowser(element, {
    genomeUrl: "https://data.example.org/genomes/demo-v1/demo-v1.json",
  });
}
```

Use a trusted HTTPS assembly JSON with public file URLs. Keep query parameters, credentials and fragments out of the assembly URL. The file supplies the ID. Pass `genomeName` only to require a match and omit `catalogUrl` and `customGenome`. React accepts `<GenomeViewer genomeUrl={url} />`.

For a local genome project exported by WashU, pass the visitor’s selected `File` to the optional project reader. See [the local project example](http://localhost:8000/project.html) after starting the example server below.

```js
import { createBrowser } from "@twlab/eg/embed/basic";

async function openLocal(element, file, signal) {
  const { openGenomeProject } = await import("@twlab/eg/project");
  const options = await openGenomeProject(file, { signal });
  return createBrowser(element, { ...options, signal });
}
```

In React, pass those same options to `<GenomeViewer {...options} />`. The ZIP reader validates up to 256 MiB of files in a worker. The options contain live files. Keep them in memory. The reader uses only the included annotations and DNA and ignores external reference links. Only select files on trusted sites. With plain HTML, use `./project.js` from the standard ZIP or installed package alongside either viewer.

Zoom in to see indexed DNA or call `await viewer.getSequence("ctgA:11-85")`. The JavaScript method reads up to 1,000,000 bases without moving the viewer. Omit the region for the current view. It requires a `publicFasta` in the assembly or a local `reference` containing FASTA and index files (`fasta`, `index` and optional `gzi` for BGZF). Call `viewer.destroy()` to release the reader and cancel outstanding requests.

## React

```jsx
import { GenomeViewer } from "@twlab/eg/viewer";

export function GenePanel({ position = "chr17:7660000-7690000" }) {
  return (
    <GenomeViewer
      genomeName="hg38"
      viewRegion={position}
      onRegionChange={({ viewRegion }) => console.log(viewRegion)}
    />
  );
}
```

Change `position` to move the panel. To use the full Browser with menus, import the stylesheet once in your application.

```jsx
import { GenomeHub } from "@twlab/eg/browser";
import "@twlab/eg/style.css";

export function BrowserPanel() {
  return <GenomeHub genomeName="hg38" viewRegion="chr17:7660000-7690000" height={600} />;
}
```

The package root also exports both React components. Use a client component for interaction. Server rendering produces a loading message until the component mounts. Full Browser instances keep sessions in memory by default. For optional 3D tracks, the host must provide `window.$3Dmol`.

`GenomeHub` hides the credits and Terms of Use footer by default. Set `showDisclosure={true}` to display it.

## Try the included examples

Run `python3 -m http.server 8000` in the extracted example ZIP or in `node_modules/@twlab/eg`. Visit [localhost:8000](http://localhost:8000/), select a gene, then try **Find gene** to explore GENCODE v50 transcripts. Open [the iframe example](http://localhost:8000/iframe.html) to try the hosted Browser without a JavaScript integration.

To use the JavaScript viewer without a bundler, copy `embed.js` next to your HTML page and use `import { createBrowser } from "./embed.js"` in a module script. For Basic, copy `embed-basic.js` from the installed package and import from `"./embed-basic.js"`. To reproduce the example tracks, serve the included `gencode-v50-hg38.json` on your site and pass its URL as `dataHub`.

The human gene examples read public data over the network. The lightweight viewers load the selected assembly from the WashU catalog by default. Supply `catalogUrl` for a different catalog or use `customGenome` and your own tracks for local data.

## Upgrading from wuepgg

Install `@twlab/eg`, change the package name in your imports, and use `@twlab/eg/style.css` for the full Browser. To persist a full Browser session on your site, set `storeConfig={{ storeId: "your-panel", enablePersistence: true }}` explicitly. This can store track URLs in the visitor's browser.

See the [embedding guide](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md) and [example project](https://github.com/twlab/embed-eg3). Report problems in [GitHub Issues](https://github.com/twlab/eg3/issues).

## License

See the included `LICENSE.txt` for Washington University's non-commercial terms and citation instructions. Keep `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt` with redistributed copies.
