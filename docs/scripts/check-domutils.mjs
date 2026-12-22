// Exercise Docusaurus consumers in both module systems before bundling the guide.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { load } from "cheerio";

const require = createRequire(import.meta.url);
for (const parse of [load, require("cheerio").load]) {
  const $ = parse('<ol><li id="first">DNA</li><li>Genes</li></ol>');
  assert.equal($("ol > li:first").text(), "DNA");
  assert.equal($("#first").next().text(), "Genes");
  assert.equal($("li").filter(":not(#first)").text(), "Genes");
}

// The error renderer still has its own older css-select and htmlparser2.
const RenderKid = require("renderkid");
const renderer = new RenderKid();
renderer.style({ hidden: { display: "none" } });
const output = renderer.render("<div>Visible<hidden>Ignored</hidden></div>");
assert.match(output, /Visible/);
assert.doesNotMatch(output, /Ignored/);

const icon = require("svgo").optimize(
  '<svg xmlns="http://www.w3.org/2000/svg"><style>.active{fill:red}</style><rect class="active" width="4" height="3"/></svg>',
  { plugins: ["inlineStyles"] },
);
assert.match(icon.data, /<rect[^>]+style="fill:red"/);
console.log("Verified guide HTML selectors, error formatting and SVG styles.");
