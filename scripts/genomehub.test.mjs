import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

function run(cwd, script, ...args) {
  execFileSync(process.execPath, [script, ...args], { cwd, stdio: 'pipe' });
}
const repo = dirname(import.meta.dirname);
const cli = (...args) => run(repo, 'scripts/genomehub.mjs', ...args);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
function write(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'eg3-genomehub-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, original: join(root, 'original'), source: join(root, 'source'), out: join(root, 'genomes') };
}

test('standalone tool preserves every exported assembly, track, public hub and picker entry', t => {
  const { root, original, source, out } = workspace(t);
  run(repo, 'scripts/export-genomes.mjs', original);
  cli('bundle', join(root, 'genomehub.cjs'));
  const tool = (...args) => run(root, 'genomehub.cjs', ...args);
  tool('split', original, source);
  const human = read(join(original, 'hg38.json'));
  const folder = join(source, 'assemblies/hg38');
  assert.deepEqual(human.snpSearch, { species: 'human', assembly: 'GRCh38' });
  assert.deepEqual(read(join(folder, 'genome.json')).snpSearch, human.snpSearch);
  assert.deepEqual(read(join(original, 'hg19.json')).snpSearch, { species: 'human', assembly: 'GRCh37' });
  assert.equal(read(join(original, 'mm10.json')).snpSearch, undefined);
  assert.deepEqual(read(join(folder, 'annotationTracks.json')), human.annotationTracks);
  assert.deepEqual(read(join(folder, 'publicHubs.json')), {
    publicHubData: human.publicHubData, publicHubList: human.publicHubList,
  });
  tool('check', source);
  tool('build', source, out);
  assert.deepEqual(readdirSync(out).sort(), readdirSync(original).sort());
  for (const file of readdirSync(original)) {
    assert.deepEqual(read(join(out, file)), read(join(original, file)), file);
  }
  tool('verify', out);
});

function sample(t) {
  const { source, out } = workspace(t);
  write(join(source, 'index.json'), { schemaVersion: 2, defaultHubId: 'lab', hubs: ['lab', 'pilot'] });
  for (const [id, assemblies] of [['lab', ['A.1', 'B.1']], ['pilot', ['A.1']]]) {
    write(join(source, 'hubs', id + '.json'), { id, label: id, species: [{ name: 'Example', assemblies }] });
  }
  for (const id of ['A.1', 'B.1']) {
    const folder = join(source, 'assemblies', id);
    write(join(folder, 'genome.json'), { id, defaultRegion: 'chr1:1-20' });
    write(join(folder, 'chromosomes.json'), [{ name: 'chr1', length: 500 }]);
  }
  cli('build', source, out);
  return { source, out };
}

test('public FASTA metadata survives split and build, while signed URLs fail validation', t => {
  const { out } = sample(t);
  const file = join(out, 'A.1.json');
  const publicFasta = { url: 'https://example.org/reference.fa', fai: 'https://example.org/reference.fai' };
  write(file, { ...read(file), publicFasta });
  const editable = join(dirname(out), 'editable');
  cli('split', out, editable);
  const source = join(editable, 'assemblies/A.1/genome.json');
  assert.deepEqual(read(source).publicFasta, publicFasta);
  const rebuilt = join(dirname(out), 'rebuilt');
  cli('build', editable, rebuilt);
  assert.deepEqual(read(join(rebuilt, 'A.1.json')).publicFasta, publicFasta);
  write(source, { ...read(source), publicFasta: { url: publicFasta.url + '?token=test' } });
  assert.throws(() => cli('check', editable), /publicFasta/);
});

test('a split and rebuild keeps an implicit default hub without replacing the index', t => {
  const { out } = sample(t);
  const index = join(out, 'index.json');
  const { schemaVersion, hubs } = read(index);
  write(index, { schemaVersion, hubs });
  utimesSync(index, 1000, 1000);
  const editable = join(dirname(out), 'editable');
  cli('split', out, editable);
  cli('build', editable, out);
  assert.equal(statSync(index).mtimeMs, 1000000);
  assert.deepEqual(read(index), { schemaVersion, hubs });
});

test('a source tree cannot be used as output or redirect a write through a symbolic link', t => {
  const { source, out } = sample(t);
  assert.throws(() => cli('build', source, join(source, 'output')), /separate/);
  const published = join(out, 'B.1.json');
  const original = read(published);
  const target = join(dirname(out), 'other.json');
  write(target, original);
  rmSync(published);
  symlinkSync(target, published);
  write(join(source, 'assemblies/B.1/genome.json'), { id: 'B.1', defaultRegion: 'chr1:2-15' });
  assert.throws(() => cli('build', source, out), /symbolic link/);
  assert.deepEqual(read(target), original);
});

const genes = { type: 'refbed', name: 'Genes', url: 'https://example.org/genes.gz' };

test('one edit updates only the shared assembly and leaves older files in place', t => {
  const { source, out } = sample(t);
  assert.deepEqual(readdirSync(out).sort(), ['A.1.json', 'B.1.json', 'index.json']);
  for (const file of readdirSync(out)) utimesSync(join(out, file), 1000, 1000);

  const tracks = { Genes: [{ ...genes, options: { searchIndex: genes.url + '.names.tsv.gz' } }] };
  const editable = join(source, 'assemblies/A.1/annotationTracks.json');
  write(editable, tracks);
  assert.throws(() => cli('split', out, source), /source/i);
  assert.deepEqual(read(editable), tracks);
  cli('build', source, out);
  assert.deepEqual(read(join(out, 'A.1.json')).annotationTracks, tracks);
  for (const file of ['B.1.json', 'index.json']) assert.equal(statSync(join(out, file)).mtimeMs, 1000000);

  write(join(source, 'index.json'), { schemaVersion: 2, defaultHubId: 'pilot', hubs: ['pilot'] });
  cli('build', source, out);
  assert.deepEqual(read(join(out, 'index.json')).hubs.map(hub => hub.id), ['pilot']);
  assert.equal(read(join(out, 'B.1.json')).id, 'B.1');
});

test('invalid input cannot partially replace a working catalog', t => {
  const { source, out } = sample(t);
  const snapshot = () => readdirSync(out).sort().map(file => [file, readFileSync(join(out, file), 'utf8')]);
  const before = snapshot();
  write(join(source, 'assemblies/A.1/genome.json'), { id: 'A.1', defaultRegion: 'chr1:5-10' });
  const badTrack = { ...genes, options: { searchIndex: 'file:///tmp' } };
  const wrongHub = { ...read(join(source, 'hubs/lab.json')), id: 'other' };
  const invalid = [
    ['assemblies/B.1/chromosomes.json', [{ name: 'chr1', length: 501 }], /chromosome|coordinate/i],
    ['assemblies/B.1/annotationTracks.json', { Genes: [badTrack] }, /annotationTracks\.Genes\[0\]/],
    ['assemblies/B.1/genome.json', { id: 'A.1', defaultRegion: 'chr1:1-20' }, /identity|genome ID/i],
    ['hubs/lab.json', wrongHub, /hub ID|mismatch/i],
    ['index.json', { schemaVersion: 2, hubs: ['../outside'] }, /filename|invalid.*ID/i],
  ];
  for (const [file, value, error] of invalid) {
    const path = join(source, file);
    const previous = existsSync(path) && read(path);
    write(path, value);
    assert.throws(() => cli('build', source, out), error, file);
    assert.deepEqual(snapshot(), before, file);
    if (previous) write(path, previous);
    else rmSync(path);
  }
});
