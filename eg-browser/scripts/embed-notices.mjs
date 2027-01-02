import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const licenseFile = /^(?:licen[sc]e|copying|notice)(?:[._-].*)?$/i;

async function readPackage(directory) {
  const read = async file => (await readFile(path.join(directory, file), "utf8")).replaceAll("\r\n", "\n").trim();
  const pkg = JSON.parse(await read("package.json"));
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter(f => f.isFile() && licenseFile.test(f.name)).map(f => f.name).sort();
  const texts = await Promise.all(files.map(read));
  if (!texts.length && pkg.name === "color-rgba") {
    const credit = (await read("readme.md")).match(/^\(c\) .*$/m)?.[0];
    if (credit) texts.push(credit);
  }
  return { ...pkg, id: pkg.name + "@" + pkg.version, files, body: texts.join("\n\n") };
}

// A few packages provide only an SPDX identifier and author in the npm tarball.
// Reuse unmodified standard terms from the same build, excluding other authors' credits.
function standardTerms(packages) {
  const text = name => packages.find(pkg => pkg.name === name)?.body;
  return {
    MIT: text("react")?.match(/Permission is hereby granted[\s\S]+$/)?.[0],
    "Apache-2.0": (text("dompurify") ?? text("fuse.js") ?? text("long"))?.match(/^Apache License[\s\S]+?END OF TERMS AND CONDITIONS/)?.[0],
  };
}

export function createNotices(fallbackTerms = {}) {
  const roots = new Set();
  const vendor = new Set();
  function add(id) {
    const file = id.replace(/^\0+/, "").replaceAll("\\", "/").split("?")[0];
    // Use the innermost installation, including scoped and workspace-local packages.
    const root = file.match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1];
    if (root) roots.add(root);
    else if (file.includes("/vendor/bbi-js/")) vendor.add(file);
  }

  return {
    add,
    plugin: {
      name: "embed-notices",
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === "chunk") Object.keys(chunk.modules).forEach(add);
        }
        // Tailwind inlines CSS imports before Rollup emits its module list.
        this.getWatchFiles().filter(id => id.endsWith(".css")).forEach(add);
      },
    },
    async text() {
      const packages = await Promise.all([...roots].sort().map(readPackage));
      const terms = standardTerms(packages);
      const notices = new Map();
      for (const { id, license, author, body, files } of packages) {
        const parts = [id + (typeof license === "string" ? " (" + license + ")" : ""), body];
        if (!files.some(file => !/^notice/i.test(file))) {
          const credit = typeof author === "string" ? author : author?.name;
          const licenseText = terms[license] || fallbackTerms[license];
          if (!credit || !licenseText) throw new Error("Missing bundled license for " + id);
          parts.push("Package author: " + credit, licenseText);
        }
        notices.set(id, parts.filter(Boolean).join("\n\n"));
      }
      for (const file of vendor) {
        const source = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
        const header = source.replace(/^\/\* eslint-disable \*\/\s*/, "").replace(/^\/\* -\*- .*?\*\/\s*/, "");
        const credit = header.match(/^(?:\/\/[^\n]*\n)+|^\/\*[\s\S]*?\*\//)?.[0];
        const name = file.split("/vendor/").pop();
        if (!credit) throw new Error("Missing vendor credit for " + name);
        notices.set(name, name + "\n\n" + credit.trim());
      }
      return "Third-party notices\n\n" + [...notices.keys()].sort().map(id => notices.get(id)).join("\n\n" + "-".repeat(72) + "\n\n") + "\n";
    },
  };
}
