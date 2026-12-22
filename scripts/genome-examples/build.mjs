// Build the public downloads offline with the same readers and writers as EG3.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { buildSync } from "esbuild";
import { gzipSync, strToU8, zipSync } from "fflate";

const here = fileURLToPath(new URL("./", import.meta.url));
const inputs = join(here, "sources");
const output = join(here, "../../docs/static/downloads/genomes");
const examples = JSON.parse(readFileSync(join(here, "examples.json")));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const json = value => JSON.stringify(value, null, 2) + "\n";

// Maintainer-only refresh from the four original, unmodified Ensembl archives.
// Keep complete records and their native positions, including the GTF header.
function prepare(dir, example, ext, source) {
  const raw = readFileSync(join(dir, basename(source.url)));
  assert.equal(digest(raw), source.archiveSha256, source.url);
  if (!example.contig) return raw;
  const text = gunzipSync(raw).toString();
  const subset = ext === "fa"
    ? text.split(/(?=^>)/m).find(row => row.startsWith(">" + example.contig + " "))
    : text.split("\n").filter(row => row.startsWith("#") || row.startsWith(example.contig + "\t")).join("\n") + "\n";
  assert.ok(subset);
  return gzipSync(strToU8(subset), { mtime: 0 });
}

function sourceFiles(example, rawDir) {
  const files = {};
  for (const [ext, source] of Object.entries(example.sources)) {
    const name = example.id + "." + ext;
    const path = join(inputs, name + ".gz");
    const archive = rawDir ? prepare(rawDir, example, ext, source) : readFileSync(path);
    files[name] = gunzipSync(archive);
    assert.equal(digest(files[name]), source.inputSha256, name);
    if (rawDir) writeFileSync(path, archive);
  }
  return files;
}

// Only these application functions are needed. No renderer, web server or
// network connection is required when the guide is built.
function loadBuilders() {
  const src = join(here, "../../eg-browser/src");
  const temp = mkdtempSync(join(tmpdir(), "eg3-examples-"));
  const outfile = join(temp, "builders.cjs");
  try {
    buildSync({
      stdin: { resolveDir: src, contents: `
        export { parseAssemblyText } from "./components/genome-hub/assemblyBuilder";
        export { buildFastaIndex } from "./lib/buildFastaIndex";
        export { buildAnnotation } from "./lib/annotationBuilder/build";
        export { portableGenome } from "./lib/genomeProject/model";
        export { packProject } from "./lib/genomeProject/project";
      ` },
      alias: { "@": src }, outfile, bundle: true, platform: "node", format: "cjs", target: "node22",
    });
    return createRequire(import.meta.url)(outfile);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function readme(e) {
  return `WashU Epigenome Browser | ${e.title}
${e.species} | ${e.assembly} (${e.accession}) | ${e.annotation} via Ensembl 115
${e.contig ? "Only sequence " + e.contig + " is included. Coordinates are unchanged." : "Includes all sequences in the top-level FASTA."}

1. Open https://epigenomegateway.wustl.edu/browser/ or a local mirror.
2. Choose Add custom genome > FASTA or sizes. Select ${e.id}.fa and ${e.id}.gtf together.
3. Choose an unused assembly ID. Expect ${e.transcripts} transcripts at ${e.loci} loci.
4. Set the opening region to ${e.region} (one-based, inclusive). Choose Save and open.
5. Click the coordinates. Search for ${e.geneId} and select ${e.symbol}.
   Expected transcript IDs are ${e.isoforms.join(", ")}.
6. Under Apps > Fetch Sequence, enter ${e.dnaRegion} in the list of regions and select Batch fetch.
   Expect these 40 bases on the reference strand.
>${e.dnaRegion}
${e.dna}

The source addresses and SHA-256 checksums are in source.json.
See https://epgg.github.io/use-the-browser/real-genomes
`;
}

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--prepare")) {
  throw Error("Usage: node scripts/genome-examples/build.mjs [--prepare DIRECTORY]");
}
const { parseAssemblyText, buildFastaIndex, buildAnnotation, portableGenome, packProject } = loadBuilders();
mkdirSync(output, { recursive: true });
const manifest = [];
for (const e of examples) {
  const { id, region } = e;
  const files = sourceFiles(e, args[1]);
  const file = ext => new File([files[id + ext]], id + ext);
  const fasta = file(".fa");
  const fai = await buildFastaIndex(fasta);
  const { chromosomes, total } = parseAssemblyText(fai);
  const annotation = await buildAnnotation({ file: file(".gtf"), chromosomes }, () => {});
  assert.deepEqual([chromosomes.length, total, annotation.transcripts, annotation.loci, annotation.issue, annotation.warnings],
    [e.sequences, e.bases, e.transcripts, e.loci, "", []], id);
  const archive = await packProject({
    genome: portableGenome({ id, chromosomes, defaultRegion: region }), region,
    tracks: [{ label: e.annotation + " · Ensembl 115", files: annotation.files, flip: false, options: {} }],
    reference: { fasta, index: new File([fai], id + ".fa.fai") },
  }, () => {});
  const project = Buffer.from(await archive.arrayBuffer());
  const original = zipSync({ ...files, "source.json": strToU8(json(e)), "README.txt": strToU8(readme(e)) },
    { mtime: new Date(2000, 0, 1) });
  const downloads = {};
  for (const [name, bytes] of [[id + ".eg3.zip", project], [id + "-inputs.zip", original]]) {
    writeFileSync(join(output, name), bytes);
    downloads[name] = { bytes: bytes.length, sha256: digest(bytes) };
  }
  manifest.push({ ...e, downloads });
  console.log("Built", id, e.bases, "bases,", e.transcripts, "transcripts,", e.loci, "loci");
}
writeFileSync(join(output, "manifest.json"), json(manifest));
