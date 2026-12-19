import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { readGenArkAssembly } from '../eg-tracks/src/genome-hub/genark.mjs';

const root = mkdtempSync(join(tmpdir(), 'eg3-genark-'));
const cli = join(root, 'genomehub.cjs');
const guard = join(root, 'offline.cjs');
before(() => {
  writeFileSync(guard, 'globalThis.fetch = url => { console.error("Unexpected fetch", url); process.exit(1); };');
  execFileSync(process.execPath, ['scripts/genomehub.mjs', 'bundle', cli], { cwd: dirname(import.meta.dirname) });
});
after(() => rmSync(root, { recursive: true, force: true }));

const first = 'GCA_123456789.1';
const second = 'GCF_001234567.2';
const sizes = 'scaffold.2\t4000\nscaffold.1\t8000\n';
const base = 'https://hgdownload.soe.ucsc.edu/hubs/GCA/123/456/789/' + first + '/';

function hub(id) {
  return `hub ${id} genome assembly
shortLabel Test animal
useOneFile on

genome ${id}
description Test animal
scientificName Animalis ${id === first ? 'alba' : 'nigra'}
twoBitPath ${id}.2bit
chromSizes ${id}.chrom.sizes.txt
defaultPos scaffold.1:101-300

track simpleRepeat
shortLabel Simple Repeats
type bigBed 4 +
bigDataUrl bbi/${id}_test.simpleRepeat.bb
`;
}

function workspace() {
  const cwd = mkdtempSync(join(root, 'work-'));
  mkdirSync(join(cwd, 'cache'));
  const run = (...args) => execFileSync(process.execPath, ['--require', guard, cli, ...args], { cwd, stdio: 'pipe' });
  const load = input => run('genark', input, 'source', '--offline', 'cache');
  const read = file => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
  const write = (file, data) => writeFileSync(join(cwd, file), data);
  const cache = (id, metadata = hub(id), chromosomes = sizes) => {
    write('cache/' + id + '.hub.txt', metadata);
    write('cache/' + id + '.chrom.sizes.txt', chromosomes);
  };
  return { cwd, cache, run, load, read, write };
}

test('an offline accession becomes a site assembly with the original coordinates and track URLs', () => {
  const { cache, run, load, read } = workspace();
  cache(first);
  load(first);
  run('build', 'source', 'genomes');
  run('verify', 'genomes');
  const [group] = read('genomes/index.json').hubs;
  assert.equal(group.id, 'genark');
  assert.equal(group.species[0].scientificName, 'Animalis alba');
  assert.deepEqual(group.species[0].assemblies, [first]);
  const genome = read('genomes/' + first + '.json');
  assert.equal(genome.id, first);
  assert.equal(genome.twoBitURL, base + first + '.2bit');
  assert.equal(genome.defaultRegion, 'scaffold.1:101-300');
  assert.deepEqual(genome.chromosomes, [
    { name: 'scaffold.2', length: 4000 }, { name: 'scaffold.1', length: 8000 },
  ]);
  assert.deepEqual(genome.defaultTracks.map(t => t.name), ['Ruler', 'simpleRepeat']);
  assert.ok(genome.defaultTracks.some(track =>
    track.type === 'bigbed' && track.url === base + 'bbi/' + first + '_test.simpleRepeat.bb'));
});

function gene(id, name, indexed = true) {
  const model = `
    track ${name}
    type bigGenePred
    bigDataUrl bbi/${id}_test.${name}.bb`;
  if (!indexed) return model + '\n';
  return `${model}
    searchIndex name
    searchTrix ixIxx/${id}_test.${name}.ix
`;
}

test('imports native gene models in catalog order, with one default and matching Trix files', () => {
  const { cache, run, load, read, write } = workspace();
  cache(first, hub(first) + ['xenoRefGene', 'ensGene', 'ncbiRefSeqPredicted', 'ncbiRefSeq', 'ncbiRefSeqCurated']
    .map(name => gene(first, name)).join(''));
  cache(second, hub(second) + gene(second, 'ensGene') + gene(second, 'ncbiGene'));
  write('list.tsv', first + '\n' + second + '\n');
  load('list.tsv');
  run('build', 'source', 'genomes');
  run('verify', 'genomes');
  const genome = read('genomes/' + first + '.json');
  assert.deepEqual(genome.defaultTracks.map(t => t.name), ['Ruler', 'ncbiRefSeq', 'simpleRepeat']);
  assert.deepEqual(genome.annotationTracks.Genes, [
    ['ncbiRefSeq', 'RefSeq'], ['ensGene', 'Ensembl'],
  ].map(([name, label]) => ({
    type: 'biggenepred', name, label, url: base + 'bbi/' + first + '_test.' + name + '.bb',
    options: { searchTrix: base + 'ixIxx/' + first + '_test.' + name + '.ix' },
  })));
  assert.deepEqual(genome.defaultTracks[1], genome.annotationTracks.Genes[0]);
  assert.deepEqual(read('genomes/' + second + '.json').defaultTracks.map(t => t.name),
    ['Ruler', 'ncbiGene', 'simpleRepeat']);
});

test('omits unsafe gene paths and keeps predictions and unindexed models available for display', () => {
  const { cache, load, read } = workspace();
  cache(first, hub(first) +
    gene(first, 'ncbiRefSeq').replace('bbi/', 'https://unexpected.example/') +
    gene(first, 'ncbiGene').replace('bbi/' + first, 'bbi/' + second) +
    gene(first, 'ensGene').replace('searchIndex name', 'searchIndex name2') +
    gene(first, 'augustus').replace('ixIxx/', 'https://unexpected.example/') +
    gene(first, 'xenoRefGene'));
  load(first);
  const genome = read('source/assemblies/' + first + '/genome.json');
  const { Genes } = read('source/assemblies/' + first + '/annotationTracks.json');
  assert.deepEqual(genome.defaultTracks.map(t => t.name), ['Ruler', 'ensGene', 'simpleRepeat']);
  assert.deepEqual(genome.defaultTracks[1], Genes[0]);
  assert.deepEqual(Genes.map(t => t.name), ['ensGene', 'augustus']);
  assert.ok(Genes.every(t => !t.options?.searchTrix));
});

test('opens Augustus when it is the only model, without inventing a search index', () => {
  const { cache, run, load, read } = workspace();
  cache(first, hub(first) + gene(first, 'augustus', false));
  load(first);
  run('build', 'source', 'genomes');
  const { defaultTracks, annotationTracks } = read('genomes/' + first + '.json');
  assert.deepEqual(defaultTracks.map(t => t.name), ['Ruler', 'augustus', 'simpleRepeat']);
  assert.deepEqual(defaultTracks[1], {
    type: 'biggenepred', name: 'augustus', label: 'Augustus predictions',
    url: base + 'bbi/' + first + '_test.augustus.bb',
  });
  assert.deepEqual(annotationTracks.Genes, [defaultTracks[1]]);
});

// Match UCSC's Release 2 declarations with Liftoff before CAT to test priority.
const hprc = hub(first).replace('description Test animal', 'taxId 9606')
  .replace('Animalis alba', 'Homo sapiens') + gene(first, 'augustus', false) + `
track hprcLiftoffGenes
type bigGenePred
bigDataUrl contrib/hprc2annot/liftoffGenes.bb
searchIndex name,name2

track hprcCatGenes
type bigGenePred
bigDataUrl contrib/hprc2annot/catGenes.bb
searchIndex name,name2

track hprcMethylation
type bigWig 0 100
bigDataUrl contrib/hprc2annot/methylation.bw
`;

test('HPRC opens one CAT gene model and native ONT signal with an explicit percent scale', () => {
  const { cache, run, load, read } = workspace();
  cache(first, hprc);
  load(first);
  run('build', 'source', 'genomes');
  run('verify', 'genomes');
  const { defaultTracks, annotationTracks } = read('genomes/' + first + '.json');
  assert.deepEqual(defaultTracks.map(t => t.name), ['Ruler', 'hprcCatGenes', 'hprcMethylation', 'simpleRepeat']);
  const { Genes, HPRC } = annotationTracks;
  assert.deepEqual(Genes.map(t => t.name), ['hprcCatGenes', 'hprcLiftoffGenes', 'augustus']);
  assert.ok(Genes.every(t => t.type === 'biggenepred' && !t.options?.searchTrix));
  assert.equal(Genes[0].url, base + 'contrib/hprc2annot/catGenes.bb');
  assert.equal(Genes[1].url, base + 'contrib/hprc2annot/liftoffGenes.bb');
  assert.deepEqual(defaultTracks[1], Genes[0]);
  assert.deepEqual(HPRC, [defaultTracks[2]]);
  assert.equal(HPRC[0].type, 'bigwig');
  assert.equal(HPRC[0].url, base + 'contrib/hprc2annot/methylation.bw');
  assert.equal(HPRC[0].options.yScale, 'fixed');
  assert.equal(HPRC[0].options.yMin, 0);
  assert.equal(HPRC[0].options.yMax, 100);
});

test('HPRC tracks require a human hub and exact local paths, names and types', async () => {
  const parse = async text => (await readGenArkAssembly(async (_, wantSizes) => wantSizes ? sizes : text, first)).data;
  const fallback = await parse(hprc.replace('catGenes.bb', 'liftoffGenes.bb'));
  assert.equal(fallback.defaultTracks[1].name, 'hprcLiftoffGenes');
  for (const invalid of [
    hprc.replace('taxId 9606', 'taxId 10090'),
    hprc.replaceAll('contrib/', 'https://unexpected.example/contrib/'),
    hprc.replaceAll('hprc2annot/', 'hprc2annot/../'),
    hprc.replaceAll('track hprc', 'track other'),
    hprc.replaceAll('track hprc', 'syntheticTrack on\ntrack hprc'),
    hprc.replaceAll('type bigGenePred\nbigDataUrl contrib', 'type bigBed 3\nbigDataUrl contrib')
      .replace('bigWig 0 100', 'bigWig 0 1'),
  ]) {
    const genome = await parse(invalid);
    assert.deepEqual(genome.defaultTracks.map(t => t.name), ['Ruler', 'augustus', 'simpleRepeat']);
    assert.deepEqual(genome.annotationTracks.Genes.map(t => t.name), ['augustus']);
    assert.equal(genome.annotationTracks.HPRC, undefined);
  }
});

test('an accession list adds new species while preserving an edited assembly on a repeat import', () => {
  const { cache, run, load, read, write } = workspace();
  run('export', 'original');
  run('split', 'original', 'source');
  const index = read('source/index.json');
  const previous = read('source/hubs/default.json');
  cache(first);
  cache(second);
  load(first);
  const file = 'source/assemblies/' + first + '/genome.json';
  const edited = { ...read(file), defaultRegion: 'scaffold.2:10-90' };
  write(file, JSON.stringify(edited));
  write('list.tsv', '# local panel\n\n' + first + '\n' + second + '\tDark animal\n');
  load('list.tsv');
  run('check', 'source');
  assert.deepEqual(read('source/index.json'), { ...index, hubs: [...index.hubs, 'genark'] });
  assert.deepEqual(read('source/hubs/default.json'), previous);
  const { species } = read('source/hubs/genark.json');
  assert.deepEqual(species.flatMap(item => item.assemblies).sort(), [first, second]);
  assert.equal(species.find(item => item.assemblies.includes(second)).name, 'Dark animal');
  assert.deepEqual(read(file), edited);
});

test('a failed batch leaves the existing catalog intact, even when the first entry was valid', () => {
  const { cwd, cache, load, write } = workspace();
  cache(first);
  load(first);
  cache(second);
  write('batch.tsv', second + '\nGCA_555555555.3\n');
  const source = join(cwd, 'source');
  const snapshot = () => readdirSync(source, { recursive: true, withFileTypes: true })
    .filter(item => item.isFile()).map(item => join(item.parentPath, item.name)).sort()
    .map(path => [path, readFileSync(path, 'utf8')]);
  const before = snapshot();
  assert.throws(() => load('batch.tsv'));
  assert.deepEqual(snapshot(), before);
});

test('rejects malformed accessions, stale hub versions and invalid chromosome maps', () => {
  const { cwd, cache, load, write } = workspace();
  cache(first);
  for (const invalid of ['GCA_123456789', '../' + first, first + '?other=1']) {
    write('bad.tsv', invalid + '\n');
    assert.throws(() => load('bad.tsv'), invalid);
  }
  for (const invalid of [
    hub('GCA_123456789.2'),
    hub(first).replace(first + '.2bit', '../other.2bit'),
    hub(first).replace(first + '.chrom.sizes.txt', 'https://unexpected.example/sizes.txt'),
  ]) {
    cache(first, invalid);
    assert.throws(() => load(first));
  }
  for (const malformed of [sizes + 'scaffold.1\t2\n', sizes + 'scaffold.3\t20bp\n']) {
    cache(first, hub(first), malformed);
    assert.throws(() => load(first));
  }
  assert.equal(existsSync(join(cwd, 'source/index.json')), false);
});

test('a hub cannot redirect a track to an unrelated host', () => {
  const { cache, load, run, read } = workspace();
  cache(first, hub(first).replace('bbi/', 'https://unexpected.example/'));
  load(first);
  run('build', 'source', 'genomes');
  const genome = read('genomes/' + first + '.json');
  assert.deepEqual(genome.defaultTracks.map(track => track.type), ['ruler']);
  assert.doesNotMatch(JSON.stringify(genome), /unexpected\.example|simpleRepeat/);
});

test('downloads only the two fixed metadata files and reuses the cache offline', () => {
  const { cwd, run, read, write } = workspace();
  write('network.cjs', `
    const assert = require('node:assert/strict');
    const urls = [${JSON.stringify(base + 'hub.txt')}, ${JSON.stringify(base + first + '.chrom.sizes.txt')}];
    const body = [${JSON.stringify(hub(first))}, ${JSON.stringify(sizes)}];
    globalThis.fetch = async (url, options) => {
      assert.equal(url, urls.shift());
      assert.equal(options.redirect, 'error');
      return new Response(body.shift());
    };
  `);
  execFileSync(process.execPath, ['--require', './network.cjs', cli, 'genark', first, 'source', '--cache', 'cache'], { cwd });
  run('genark', first, 'copy', '--offline', 'cache');
  run('genark', first, 'reuse', '--cache', 'cache');
  const path = '/assemblies/' + first + '/genome.json';
  assert.deepEqual(read('copy' + path), read('source' + path));
  assert.deepEqual(read('reuse' + path), read('source' + path));
  assert.throws(() => run('genark', first, '--offline'), /Usage/);
  assert.throws(() => run('genark', first, 'new', '--cache', 'new/cache'), /outside/);
});

test('a failed index replacement rolls back new folders and hub, so the same command can retry', () => {
  const { cwd, cache, run, load, read, write } = workspace();
  run('export', 'genomes');
  run('split', 'genomes', 'source');
  const before = read('source/index.json');
  cache(first);
  write('fail.cjs', `
    const fs = require('node:fs');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to.endsWith('index.json')) throw new Error('Simulated rename failure');
      rename(from, to);
    };
  `);
  const args = ['--require', guard, '--require', './fail.cjs', cli, 'genark', first, 'source', '--offline', 'cache'];
  assert.throws(() => execFileSync(process.execPath, args, { cwd, stdio: 'pipe' }), /Simulated rename failure/);
  assert.deepEqual(read('source/index.json'), before);
  assert.equal(existsSync(join(cwd, 'source/assemblies', first)), false);
  assert.equal(existsSync(join(cwd, 'source/hubs/genark.json')), false);
  load(first);
  run('check', 'source');
});
