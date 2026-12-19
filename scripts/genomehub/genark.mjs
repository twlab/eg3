import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { appendToHub } from './catalog.mjs';

const limit = 8 * 1024 * 1024;

function genArkBase(id) {
  const parts = /^(GC[AF])_(\d{3})(\d{3})(\d{3})\.[1-9]\d{0,8}$/.exec(id);
  if (!parts) throw new Error('Expected a versioned GCA or GCF accession');
  return 'https://hgdownload.soe.ucsc.edu/hubs/' + parts.slice(1).join('/') + '/' + id + '/';
}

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

// GenArk uses UCSC's one-file format. Only accept named, supported tracks.
const intervals = new Map([
  ['simpleRepeat', ['Simple repeats', '#395ca9']],
  ['cpgIslandExt', ['CpG islands', '#00865c']],
  ['cpgIslandExtUnmasked', ['Unmasked CpG islands', '#127474']],
  ['assembly', ['Assembly', '#26745a']],
  ['gap', ['Assembly gaps', '#b76b30']],
  ['allGaps', ['All gaps', '#b76b30']],
  ['windowMasker', ['WindowMasker', '#776396']],
]);

// RefSeq All already includes the curated and predicted subsets. Skip
// xenoRefGene, which projects other species' mRNAs onto this assembly.
const geneModels = new Map([
  ['ncbiRefSeq', 'RefSeq'],
  ['ncbiGene', 'NCBI GenBank'],
  ['ensGene', 'Ensembl'],
  ['augustus', 'Augustus predictions'],
]);

function stanzas(text) {
  return text.trim().split(/\r?\n[ \t]*\r?\n/).map(block => {
    const result = Object.create(null);
    for (const line of block.split(/\r?\n/)) {
      const match = /^(\S+)\s+(.+)$/.exec(line.trim());
      if (match && !match[1].startsWith('#')) result[match[1]] = match[2];
    }
    return result;
  }).filter(item => Object.keys(item).length);
}

function bigBedStanza(id, lines, name) {
  const data = lines.find(item => item.track === name && item.bigDataUrl);
  if (!data || data.syntheticTrack === 'on') return;
  const path = data.bigDataUrl;
  if (/^bbi\/[A-Za-z0-9_.+-]+\.bb$/.test(path) && path.startsWith('bbi/' + id + '_')) return data;
}

function geneTracks(id, lines) {
  const tracks = [];
  for (const [name, label] of geneModels) {
    const data = bigBedStanza(id, lines, name);
    if (data?.type !== 'bigGenePred' || !data.bigDataUrl.endsWith('.' + name + '.bb')) continue;
    const track = { type: 'biggenepred', name, label, url: genArkBase(id) + data.bigDataUrl };
    // Trix resolves terms to names in the BigBed's extra index. Require both
    // declarations and a matching accession, assembly and track basename.
    const trix = data.bigDataUrl.replace(/^bbi\//, 'ixIxx/').replace(/\.bb$/, '.ix');
    if (data.searchIndex?.split(',').includes('name') && data.searchTrix === trix) {
      track.options = { searchTrix: genArkBase(id) + trix };
    }
    tracks.push(track);
  }
  return tracks;
}

function annotationTracks(id, lines) {
  const tracks = [];
  for (const [name, [label, color]] of intervals) {
    const data = bigBedStanza(id, lines, name);
    if (!data || !/^bigBed [3-6](?:\s|$)/.test(data.type)) continue;
    tracks.push({ type: 'bigbed', name, label, url: genArkBase(id) + data.bigDataUrl, options: { color, height: 40 } });
  }
  return tracks;
}

async function assembly(read, id, label) {
  const [header, genome, ...lines] = stanzas(await read(id));
  if (header?.useOneFile !== 'on' || genome?.genome !== id || lines.some(s => s.genome) ||
      genome.twoBitPath !== id + '.2bit' || genome.chromSizes !== id + '.chrom.sizes.txt') {
    throw new Error('Expected the version-matched GenArk hub, sequence and chromosome map');
  }
  const raw = await read(id, true);
  const chromosomes = raw.trim().split(/\r?\n/).map((line, i) => {
    const match = /^(\S+)\s+(\d+)$/.exec(line.trim());
    if (!match) throw new Error('Invalid chromosome sizes at line ' + (i + 1));
    return { name: match[1], length: Number(match[2]) };
  });
  const name = label || header.shortLabel || genome.description || id;
  const ruler = { type: 'ruler', name: 'Ruler' };
  const tracks = annotationTracks(id, lines);
  const genes = geneTracks(id, lines);
  const native = genes.find(track => track.name === 'ncbiRefSeq' || track.name === 'ncbiGene');
  const defaultTracks = [
    ruler,
    ...(native ? [native] : []),
    ...tracks.filter(track => track.name === 'simpleRepeat'),
  ];
  return {
    species: { name, scientificName: genome.scientificName, assemblies: [id] },
    data: {
      id, name, defaultRegion: genome.defaultPos, chromosomes,
      twoBitURL: genArkBase(id) + genome.twoBitPath,
      defaultTracks,
      annotationTracks: { Ruler: [ruler], ...(genes.length ? { Genes: genes } : {}), 'Genome Annotation': tracks },
      publicHubList: [], publicHubData: {}, cytobands: {},
    },
  };
}

export async function importGenArk(input, source, mode, cache) {
  const list = requests(input);
  if (cache && (resolve(cache) + sep).startsWith(resolve(source) + sep)) {
    throw new Error('Keep the cache outside the source directory');
  }
  const { read, save } = metadataReader(cache, mode === '--offline');
  await appendToHub(source, 'genark', 'GenArk', list, async (id, name) => ({
    ...await assembly(read, id, name), save,
  }));
}
