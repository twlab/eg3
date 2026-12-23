// Docusaurus still pulls in css-select 4/5 and cheerio-select 2, which
// expect domutils to export isTag. Since v4 it comes from domhandler.
export * from "domutils";
export { isTag } from "domhandler";
