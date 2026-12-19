# WashU Epigenome Browser

Embed a locus on a public page with an HTML iframe, add a gene panel with JavaScript or React, or include the full Browser in a React app. See [working examples](https://github.com/twlab/embed-eg3) and the [embedding guide](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md).

## Try the gene explorer

Use the extracted ZIP or the installed package directory for the steps below. If you have an EG3 source checkout, run `yarn install --frozen-lockfile` and `yarn package:embed` from its root, then change to `docs/static/downloads/embed/`. The source directory alone lacks the compiled viewer.

Serve this directory with a static web server, for example `python3 -m http.server 8000`. Visit [localhost:8000](http://localhost:8000/). Click TP53, EGFR or BRCA1 to change the region. Select **Find gene** for GENCODE v50 search and transcript selection.

- Copy `embed.js` and `gencode-v50-hg38.json` next to your page. Keep the included license with the distribution.
- Use `iframe.html` for a click-to-load example of the full public WashU site.
- The example loads public files over the network. Provide `customGenome` and your own tracks to use local data.

```html
<div id="viewer"></div>
<script type="module">
  import { createBrowser } from "./embed.js";
  const browser = await createBrowser(document.querySelector("#viewer"), {
    genomeName: "hg38",
    viewRegion: "chr17:7660000-7690000",
    dataHub: "./gencode-v50-hg38.json",
  });
</script>
```

## React applications

Save the [preview tarball](https://github.com/twlab/embed-eg3/tree/main/vendor) in a React 18 or 19 project. Run `npm install ./wuepgg-63.0.0-preview.3.tgz` and copy `node_modules/wuepgg/gencode-v50-hg38.json` into the site's public directory.

```jsx
import { GenomeViewer } from "wuepgg/viewer";

export function GenePanel({ position = "chr17:7660000-7690000" }) {
  return (
    <GenomeViewer
      genomeName="hg38"
      viewRegion={position}
      dataHub="/gencode-v50-hg38.json"
      onRegionChange={view => console.log(view.viewRegion)}
    />
  );
}
```

Change `position` to navigate the same panel. For the full Browser with menus, use `GenomeHub` from `wuepgg/browser` and import `wuepgg/style.css`. JavaScript applications with a bundler can import `createBrowser` from `wuepgg/embed` without installing React.
