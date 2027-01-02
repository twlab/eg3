// Check both consumers, including their own nested dependencies after a frozen install.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const fromCore = createRequire(createRequire(import.meta.url).resolve("@docusaurus/core/package.json"));
const html = `<!doctype html><p class="b a" id="">chr6<!-- --> · DNA</p>
<pre>  1 &lt; 2\n  3</pre><svg viewBox="0 0 1 1"></svg>
<script type="text/javascript">const example = "a  b";</script>`;
for (const name of ["@docusaurus/bundler", "html-webpack-plugin"]) {
  const consumer = createRequire(fromCore.resolve(name));
  assert.equal(consumer("html-minifier-terser/package.json").name, "@twlab/guide-html", name);
  assert.equal(await consumer("html-minifier-terser").minify(html, { minifyJS: true }), html);
}
console.log("Verified guide markup preservation in Docusaurus and html-webpack-plugin.");
