# WashU Pangenome for JavaScript and React

Add an interactive haplotype comparison to a gene page. Visitors can choose paths, navigate, inspect sequence and export a figure. This separate module runs without an EG3 installation, an account or a site-specific backend. Existing `@twlab/eg` installations stay unchanged.

## Install

```sh
npm install @twlab/eg-pangenome
```

Place `<div id="graph"></div>` on the page and run this in a client-side module after the element exists.

```js
import { createPangenome } from "@twlab/eg-pangenome";

const graph = createPangenome(document.querySelector("#graph"), {
  mode: "tube",
  onChange: view => console.log(view.position)
});
await graph.ready;
```

The initial comparison opens at MICB. To load the module only when someone opens the comparison, use `const { createPangenome } = await import("@twlab/eg-pangenome")` in your click handler. Call `graph.destroy()` when leaving the page.

See the [embedding guide](https://github.com/twlab/eg3/blob/main/docs/docs/embedding.md#pangenome-viewer) for two-way navigation with a regular track viewer and the [pangenome tutorial](https://github.com/twlab/eg-pangenome-demo) for worked examples.

## Run the included example

Serve `node_modules/@twlab/eg-pangenome/` or the extracted `eg3-pangenome.zip` directory over HTTP or HTTPS. For example, run `python3 -m http.server 8000 --bind 127.0.0.1` there and open [localhost:8000](http://localhost:8000/). Opening `index.html` as a local file can block module loading.

Choose **KIR3DL1** to switch loci. Switch between **Tube** and **Sequence**. The region below the panel is updated by the host page. The bundled HPRC release 1 sample works with no external data requests.

### Add to an HTML page

Copy `index.js` to your site alongside the license and third-party notices. The module includes the styles, worker, SQLite WebAssembly engine and sample graph.

```html
<div id="graph"></div>
<script type="module">
  import { createPangenome } from "./index.js";
  const graph = createPangenome(document.querySelector("#graph"), {
    mode: "tube",
    onChange: view => console.log(view.position),
    onError: error => console.error(error)
  });
  await graph.ready;
</script>
```

### Use React

The optional React entry uses your app's React 18 or 19. The viewer mounts on the client and closes on unmount. If the initial graph fails to open, correct the settings or restore connectivity and change the component’s `key` to retry.

```jsx
import { useState } from "react";
import { PangenomeViewer } from "@twlab/eg-pangenome/react";

export default function GenePage() {
  const [view, setView] = useState({ mode: "tube" });
  return <PangenomeViewer view={view} onChange={setView} onError={console.error} />;
}
```

## Choose data

| Graph | Reference and coverage | Display |
| --- | --- | --- |
| `example-1` (default) | Local subset at MICB and KIR3DL1 on `hg38` or `t2t-chm13-v2.0` | `linear`, `tube`, `variants`, `sequence` |
| `hprc-2.1` | Remote HPRC v2.1, `hg38` only | Also `walks`, `epigenome`, genome overview and built-in measurements where available |

```js
const graph = createPangenome(element, {
  graph: "hprc-2.1",
  assembly: "hg38",
  position: "chr6:31502001-31502700",
  lanes: ["HG00438#1", "HG00438#2"],
  mode: "sequence"
});
await graph.ready;
```

The default interval is MICB, the default mode is Linear and the default lanes are the two HG00438 haplotypes. Supply one or two distinct sample paths. HPRC v2.1 reads a public assembly catalog and uses HTTPS byte ranges against a version-checked graph and path index. Optional layers can contact additional assay hosts. Set `overlay: true` for methylation and genes, or choose `layers` from `"ont"`, `"pacbio"` and `"rna"`. Data availability depends on the selected paths and region. The graph panel reports gaps, unsupported intervals and data errors.

## JavaScript API

- `createPangenome(element, options)` returns a handle. Mount once per element. Choose `theme: "light"` or `"dark"`. Invalid configuration throws before mounting.
- `await graph.ready` waits for the graph and path list. Opening failures reject this promise and invoke `onError`. Interval drawing continues asynchronously.
- `graph.setRegion("chr6:31502801-31504400")` accepts one-based inclusive coordinates. Changing the interval clears locus-specific selections. Repeating the same position is harmless.
- `graph.getView()` returns a copy of the portable comparison. `onChange(view)` receives changes, including path, mode and pin changes. The host decides whether to save it.
- `graph.setView(view)` restores a comparison on the same graph and assembly. Pass a complete view such as `{ ...graph.getView(), mode: "tube", site: undefined }` when leaving Sequence. To restore across graphs, initialize a new viewer with `createPangenome(element, session.pangenome)` after checking the saved comparison exists. Pass the comparison object only. Preserve internal site and walk fields from `getView()` without converting them.
- `graph.getLink()` returns a Full WashU Browser link for the built-in comparison only. It excludes the host page URL, regular browser tracks, custom signal URLs and local files. Anyone with the link can see the interval and comparison.
- `graph.destroy()` stops the worker, unmounts the UI and releases the host. Call it when removing the element or switching graphs. React handles this automatically.

See `index.d.ts` and `react.d.ts` for the complete types. The module uses Shadow DOM for styles. Sites with restrictive content security policies should test WebAssembly, blob workers, injected styles and the required public data origins. Keep the worker and WebAssembly support enabled for this component.

## Build from the EG3 source tree

From the repository root run `yarn package:pangenome` and then `yarn test:pangenome` with Chrome installed. The ZIP and versioned npm archive are in `dist/`. These commands do not publish anything.

The WashU terms in `LICENSE.txt` apply. See `THIRD_PARTY_NOTICES.txt` for the engine, graph reader and sample attribution.
