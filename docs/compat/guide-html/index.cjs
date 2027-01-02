// The guide needs the async minify(html, options) API at module load time,
// even when Docusaurus skips HTML minification. Preserve the rendered markup,
// including React hydration markers. Webpack still optimizes JS and CSS.
exports.minify = async function minify(html) {
  if (typeof html !== "string") throw new TypeError("Expected guide HTML");
  return html;
};
