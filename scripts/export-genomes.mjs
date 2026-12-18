#!/usr/bin/env node
// Run from the EG3 repository root after installing the workspace dependencies.
// Each file is built from the registered genome, never from a saved user session.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';

const check = process.argv[2] === '--check';
if (process.argv.length !== (check ? 4 : 3)) {
  throw new Error('Usage: node scripts/export-genomes.mjs NEW_DIRECTORY or --check EXISTING_DIRECTORY');
}
const out = resolve(process.argv[check ? 3 : 2]);
const require = createRequire(resolve('package.json'));
const { build } = require('esbuild');
const temp = await mkdtemp(join(tmpdir(), 'eg3-genomes-'));
let models;
try {
  const outfile = join(temp, 'models.cjs');
  await build({
    stdin: {
      contents: [
        'export {allGenomes} from "./eg-tracks/src/models/genomes/allGenomes"',
        'export {builtInGenomeHubs, parseGenomeIndex} from "./eg-browser/src/lib/genomeHubIndex"',
        'export {parseSiteGenome} from "./eg-tracks/src/genome-hub/SiteGenome"',
        'export {default as GenomeSerializer} from "./eg-tracks/src/genome-hub/GenomeSerializer"',
        'export {preferredGeneIndex, geneSearchTabs} from "./eg-tracks/src/geneSearch/sources"',
      ].join('\n'),
      resolveDir: process.cwd(), loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', loader: { '.js': 'jsx' }, outfile,
  });
  models = require(outfile);
} finally {
  await rm(temp, { recursive: true, force: true });
}
const { allGenomes, builtInGenomeHubs, parseGenomeIndex, parseSiteGenome, GenomeSerializer, preferredGeneIndex, geneSearchTabs } = models;

// Check the exact files a site will serve, including new accessions. No writes
// or network requests are needed when maintaining an existing directory.
if (check) {
  async function read(filename) {
    const file = join(out, filename);
    const info = await stat(file);
    assert(info.isFile() && info.size <= 8 * 1024 * 1024, filename + ': expected JSON up to 8 MiB');
    return JSON.parse(await readFile(file, 'utf8'));
  }
  const { ids, collections } = parseGenomeIndex(await read('index.json'));
  const builtins = new Map(allGenomes.map(g => [g.genome.getName(), g]));
  for (const id of ids) {
    try {
      parseSiteGenome(await read(id + '.json'), builtins.get(id) ?? id);
    } catch (error) {
      throw new Error(id + '.json: ' + error.message);
    }
  }
  console.log('Validated %d assemblies across %d hubs.', ids.size, Object.keys(collections).length);
  process.exit(0);
}

// Some SARS-CoV-2 hub descriptions are React links or logos. Retain readable
// text and the destination rather than serializing a framework-specific object.
function description(value) {
  if (Array.isArray(value)) return value.map(description).join('');
  if (typeof value === 'string') return value;
  const { type, props } = value;
  if (type === 'img') return props.alt || props.src;
  if (type === 'a') return description(props.children) + ' (' + props.href + ')';
  if (type === 'span') return description(props.children);
  throw new Error('Unexpected hub description element: ' + type);
}
function plain(value) {
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (item?.$$typeof) return description(item);
    if (typeof item === 'function' || typeof item === 'symbol') throw new Error('Not JSON: ' + key);
    return item;
  }));
}

function portable(config) {
  const data = plain(GenomeSerializer.serialize(config));
  for (const c of data.chromosomes) {
    c.length = Number(c.length);
    assert(Number.isSafeInteger(c.length) && c.length > 0, data.id + ': ' + c.name);
  }
  // Use objects for optional dictionaries and an array for hub entries.
  data.annotationTracks ??= {};
  data.publicHubData ??= {};
  data.publicHubList ??= [];
  return data;
}

function compactTrack(track) {
  const result = { ...track };
  for (const key of ['isSelected','isText','waitToUpdate','changeConfigInitial','flip']) {
    if (result[key] === false) delete result[key];
  }
  for (const key of ['fileObj', 'url']) if (result[key] === '') delete result[key];
  if (result.label === result.name) delete result.label;
  if (result.options?.label === track.label) delete result.options.label;
  if (result.metadata?.['Track type'] === result.type) delete result.metadata['Track type'];
  for (const key of ['options','metadata','textConfig','apiConfig','queryEndpoint','files','tracks']) {
    if (result[key] && Object.keys(result[key]).length === 0) delete result[key];
  }
  return result;
}

const files = new Map();
const overview = [];
for (const config of allGenomes) {
  const original = portable(config);
  const { id } = original;
  assert(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(id) && id !== 'index' && !files.has(id), id);
  assert.equal(new Set(original.chromosomes.map(c => c.name)).size, original.chromosomes.length, id);
  const data = plain(original);
  data.defaultTracks = data.defaultTracks.map(compactTrack);
  const entry = {
    id, name: data.name, defaultRegion: data.defaultRegion, twoBitURL: data.twoBitURL,
    defaultTracks: data.defaultTracks, annotationTracks: data.annotationTracks,
    publicHubList: data.publicHubList, publicHubData: data.publicHubData,
    chromosomes: data.chromosomes, cytobands: data.cytobands,
  };
  const text = JSON.stringify(entry, null, 2) + '\n';
  const restored = parseSiteGenome(JSON.parse(text), config);
  assert.deepEqual(portable(restored), original, id + ': definition changed');
  const initial = config.navContext.parse(original.defaultRegion);
  const after = restored.navContext.parse(original.defaultRegion);
  assert(initial && after, id + ': bad initial coordinates');
  assert.deepEqual([after.start, after.end], [initial.start, initial.end], id + ': coordinate drift');
  assert.equal(restored.navContext.getTotalBases(), config.navContext.getTotalBases(), id);
  const labels = g => geneSearchTabs(g.annotationTracks, g.defaultTracks, id, id, false, g.defaultTracks).map(t => t.label);
  assert.deepEqual(labels(restored), labels(config), id + ': search sources changed');
  assert.equal(preferredGeneIndex(restored.annotationTracks, id), preferredGeneIndex(config.annotationTracks, id));
  files.set(id, text);
  overview.push([id,entry.chromosomes.length,entry.defaultTracks.length,labels(restored).join(' + '),
    Buffer.byteLength(text),gzipSync(text).length]);
}
const index = builtInGenomeHubs();
const { ids } = parseGenomeIndex(index);
assert.deepEqual([...ids].sort(), [...files.keys()].sort());
await mkdir(out);
for (const [id, text] of files) await writeFile(join(out, id + '.json'), text, { flag: 'wx' });
await writeFile(join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n', {flag: 'wx'});
console.log(['Assembly','Chromosomes','Default tracks','Search tabs','JSON bytes','Gzip bytes'].join('\t'));
for (const row of overview) console.log(row.join('\t'));
