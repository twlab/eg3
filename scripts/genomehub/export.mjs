// Produce the initial site catalog from the bundled genomes, never from a user session.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { allGenomes } from '../../eg-tracks/src/models/genomes/allGenomes';
import { builtInGenomeHubs, parseGenomeIndex } from '../../eg-browser/src/lib/genomeHubIndex';
import { parseSiteGenome } from '../../eg-tracks/src/genome-hub/SiteGenome';
import GenomeSerializer from '../../eg-tracks/src/genome-hub/GenomeSerializer';
import { preferredGeneIndex, geneSearchTabs } from '../../eg-tracks/src/geneSearch/sources';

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

export function exportGenomes(out) {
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
      snpSearch: data.snpSearch,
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
  mkdirSync(out);
  for (const [id, text] of files) writeFileSync(join(out, id + '.json'), text, { flag: 'wx' });
  writeFileSync(join(out, 'index.json'), JSON.stringify(index, null, 2) + '\n', {flag: 'wx'});
  console.log(['Assembly','Chromosomes','Default tracks','Search tabs','JSON bytes','Gzip bytes'].join('\t'));
  for (const row of overview) console.log(row.join('\t'));
}
