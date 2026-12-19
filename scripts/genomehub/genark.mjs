import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { genArkBase, readGenArkAssembly } from '../../eg-tracks/src/genome-hub/genark.mjs';
import { appendToHub } from './catalog.mjs';

const limit = 8 * 1024 * 1024;

function localFile(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.size > limit) throw new Error(path + ': expected a file up to 8 MiB');
  return readFileSync(path, 'utf8');
}

// Only these two fixed metadata paths are fetched. Never follow a redirect,
// an include statement or an arbitrary URL supplied in a hub.
function metadataReader(cache, offline) {
  if (cache && !offline) mkdirSync(cache, { recursive: true });
  if (cache && !lstatSync(cache).isDirectory()) throw new Error('Expected a cache directory');
  let next = 0;
  const pending = new Map();
  async function read(id, sizes = false) {
    const base = genArkBase(id);
    const filename = sizes ? id + '.chrom.sizes.txt' : 'hub.txt';
    const path = cache && join(cache, sizes ? filename : id + '.hub.txt');
    const saved = path ? localFile(path) : undefined;
    if (saved !== undefined) return saved;
    if (offline) throw new Error('Missing offline file ' + path);

    // Keep requests to the static download server sequential and spaced.
    if (Date.now() < next) await wait(next - Date.now());
    next = Date.now() + 1000;
    const response = await fetch(base + filename, {
      redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'EG3-GenomeHub/1.0 (+https://github.com/twlab/eg3)' },
    });
    if (!response.ok) throw new Error(filename + ': HTTP ' + response.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > limit) throw new Error(filename + ' exceeds 8 MiB');
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks).toString('utf8');
    if (!data.trim() || data.trimStart().startsWith('<')) throw new Error('Unexpected response for ' + filename);
    if (path) pending.set(path, data);
    return data;
  }
  // Only save complete, validated metadata pairs, one assembly at a time.
  function save() {
    if (!pending.size) return;
    const temp = mkdtempSync(join(cache, '.download-'));
    try {
      for (const [path, data] of pending) {
        const file = join(temp, 'metadata');
        writeFileSync(file, data, { flag: 'wx' });
        renameSync(file, path);
      }
      pending.clear();
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  return { read, save };
}

// Accept an explicit list only. A full UCSC assembly listing has additional
// columns and must never accidentally trigger tens of thousands of downloads.
function requests(input) {
  if (/^GC[AF]_\d+\.\d+$/.test(input)) {
    genArkBase(input);
    return new Map([[input, undefined]]);
  }
  const text = localFile(input);
  if (!text) throw new Error('Expected a versioned accession or an accession list');
  const result = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const [id, name, extra] = line.split('\t').map(s => s.trim());
    genArkBase(id);
    if (extra !== undefined || result.has(id) || name?.length > 240) {
      throw new Error('Expected one unique accession and optional display name per line at ' + id);
    }
    result.set(id, name || undefined);
  }
  if (!result.size) throw new Error('Empty accession list');
  return result;
}

export async function importGenArk(input, source, mode, cache) {
  const list = requests(input);
  if (cache && (resolve(cache) + sep).startsWith(resolve(source) + sep)) {
    throw new Error('Keep the cache outside the source directory');
  }
  const { read, save } = metadataReader(cache, mode === '--offline');
  await appendToHub(source, 'genark', 'GenArk', list, async (id, name) => ({
    ...await readGenArkAssembly(read, id, name), save,
  }));
}
