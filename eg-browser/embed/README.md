# WashU Epigenome Browser

## Try the gene explorer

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

Install the matching preview tarball in a React 18 or 19 application. Import `GenomeViewer` from `wuepgg/viewer` for a lightweight inline view. The full `GenomeHub` from `wuepgg/browser` requires `import "wuepgg/style.css"`. Plain JavaScript applications can import `createBrowser` from `wuepgg/embed` without installing React.

See the [embedding guide](https://epgg.github.io/embedding) for options, events, examples and hosting requirements.
