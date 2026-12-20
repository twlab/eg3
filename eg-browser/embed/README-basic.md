# WashU Epigenome Browser Basic viewer

Use `embed.js` to add a genome panel to a web page. This single JavaScript module includes the runtime and styles and uses the same `createBrowser` API as the standard standalone viewer. Basic supports gene search and standard tracks such as refBed and bigWig. In a mixed hub it marks unavailable rows and keeps the other tracks visible.

For dynamic tracks, switch to the [standard JavaScript viewer](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md#without-a-bundler) and its matching license notices. Your `createBrowser` calls stay the same. Linked 3D views and genome alignments require the [full Browser](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md#full-browser).

## Try the example

Unzip the archive, run `python3 -m http.server 8000 --bind 127.0.0.1` in the extracted folder, then open [localhost:8000](http://localhost:8000/). Choose TP53, EGFR or BRCA1. The example reads the local `gencode-v50-hg38.json` hub and fetches assembly and annotation data over the network.

## Use it on your site

Place `embed.js` alongside your page. The example below also uses `gencode-v50-hg38.json`. Replace its URL with your own hub or omit `dataHub` for the assembly defaults. TypeScript projects can keep `embed.d.ts` and `api.d.ts` beside the module.

```html
<div id="viewer"></div>
<script type="module">
  import { createBrowser } from "./embed.js";
  const viewer = await createBrowser(document.querySelector("#viewer"), {
    genomeName: "hg38",
    viewRegion: "chr17:7660000-7690000",
    dataHub: "./gencode-v50-hg38.json",
  });
</script>
```

Coordinates are one-based and inclusive. Call `viewer.setRegion(region)` to navigate, `viewer.getView()` to read the current view, and `viewer.destroy()` before reusing the container. See the [embedding guide](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md) for track and region controls.

## Rebuild

From the [EG3 repository root](https://github.com/twlab/eg3) with dependencies installed, run `yarn package:embed --basic`. This creates `dist/eg3-embed-basic.zip` locally and leaves the standard downloads unchanged.

See `LICENSE.txt` for the non-commercial terms and citation instructions. Keep it and `THIRD_PARTY_NOTICES.txt` with redistributed copies.
