import {
  lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { parseGenomeIndex } from '../../eg-browser/src/lib/genomeHubIndex';
import { isSiteAssemblyId, parseSiteGenome } from '../../eg-tracks/src/genome-hub/SiteGenome';
import { allGenomes } from '../../eg-tracks/src/models/genomes/allGenomes';

const builtins = new Map(allGenomes.map(g => [g.genome.getName(), g]));
const limit = 8 * 1024 * 1024;
const genomeFields = ['id', 'name', 'defaultRegion', 'twoBitURL', 'publicFasta', 'snpSearch', 'defaultTracks'];

function info(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(path + ': unexpected symbolic link');
  return stat;
}

function directory(path) {
  if (!info(path)?.isDirectory()) throw new Error(path + ': expected a directory');
  return path;
}

function read(file, optional = false) {
  const stat = info(file);
  if (!stat && optional) return undefined;
  if (!stat?.isFile() || stat.size > limit) throw new Error(file + ': expected a JSON file up to 8 MiB');
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file)));
  } catch (error) {
    throw new Error(file + ': ' + error.message);
  }
}

function encode(data, name) {
  const text = JSON.stringify(data, null, 2) + '\n';
  if (Buffer.byteLength(text) <= limit) return text;
  const compact = JSON.stringify(data);
  if (Buffer.byteLength(compact) > limit) throw new Error(name + ' exceeds the Browser limit of 8 MiB');
  return compact;
}

function write(folder, name, data) {
  if (data !== undefined) writeFileSync(join(folder, name), encode(data, name), { flag: 'wx' });
}

function fields(object, allowed, file) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error(file + ': expected an object');
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new Error(file + ': unexpected field ' + key);
  }
}

function uniqueNames(ids) {
  // Avoid colliding paths on case-insensitive volumes, including index.json.
  const seen = new Set(['index']);
  for (const id of ids) {
    if (!isSiteAssemblyId(id) || seen.has(id.toLowerCase())) {
      throw new Error('Invalid or conflicting filename for ID ' + id);
    }
    seen.add(id.toLowerCase());
  }
}

function sourceIndex(root) {
  const index = read(join(root, 'index.json'));
  if (index?.schemaVersion !== 2 || !Array.isArray(index.hubs)) throw new Error('Expected a version 2 source index');
  uniqueNames(index.hubs);
  const folder = directory(join(root, 'hubs'));
  let bytes = 0;
  const hubs = index.hubs.map(id => {
    const file = join(folder, id + '.json');
    const hub = read(file);
    if (hub?.id !== id) throw new Error(file + ': hub ID must match its filename');
    bytes += Buffer.byteLength(JSON.stringify(hub));
    if (bytes > limit) throw new Error('Combined picker index exceeds 8 MiB');
    try {
      parseGenomeIndex({ schemaVersion: 2, hubs: [hub] });
    } catch (error) {
      throw new Error(file + ': ' + error.message);
    }
    return hub;
  });
  return { ...index, hubs };
}

function sourceGenome(root, id) {
  const folder = directory(join(directory(join(root, 'assemblies')), id));
  const genome = read(join(folder, 'genome.json'));
  fields(genome, genomeFields, 'genome.json');
  const hubs = read(join(folder, 'publicHubs.json'), true);
  if (hubs !== undefined) fields(hubs, ['publicHubList', 'publicHubData'], 'publicHubs.json');
  return {
    ...genome,
    annotationTracks: read(join(folder, 'annotationTracks.json'), true),
    ...hubs,
    chromosomes: read(join(folder, 'chromosomes.json')),
    cytobands: read(join(folder, 'cytobands.json'), true),
  };
}

function splitGenome(stage, data) {
  const { chromosomes, annotationTracks, publicHubList, publicHubData, cytobands, ...genome } = data;
  const folder = join(stage, 'assemblies', genome.id);
  mkdirSync(folder);
  fields(genome, genomeFields, 'genome.json');
  write(folder, 'genome.json', genome);
  write(folder, 'chromosomes.json', chromosomes);
  write(folder, 'annotationTracks.json', annotationTracks);
  write(folder, 'cytobands.json', cytobands);
  if (publicHubList !== undefined || publicHubData !== undefined) {
    write(folder, 'publicHubs.json', { publicHubList, publicHubData });
  }
}

function splitIndex(stage, index, parsed) {
  // Legacy catalogs have no hub objects. Retain their IDs when upgrading.
  const hubs = index.schemaVersion === 1
    ? Object.keys(parsed.collections).map(id => ({ id, label: parsed.labels[id], species: index.collections[id] }))
    : index.hubs;
  const ids = hubs.map(hub => hub.id);
  uniqueNames(ids);
  mkdirSync(join(stage, 'hubs'));
  for (const hub of hubs) write(join(stage, 'hubs'), hub.id + '.json', hub);
  write(stage, 'index.json', index.schemaVersion === 1
    ? { schemaVersion: 2, defaultHubId: parsed.defaultHubId, hubs: ids }
    : { ...index, hubs: ids });
}

// Ignore top-level field order and formatting in an existing site's files.
// Order within annotation groups and menus is significant.
function sameContent(a, b) {
  const ordered = obj => JSON.stringify(Object.keys(obj).sort().map(key => [key, obj[key]]));
  return ordered(a) === ordered(b);
}

function stageChange(out, stage, name, data, text, changes) {
  const previous = read(join(out, name), true);
  if (previous !== undefined) {
    if (name === 'index.json') {
      parseGenomeIndex(previous);
    } else {
      const old = previous?.chromosomes;
      if (previous?.id !== data.id || !Array.isArray(old) || old.length !== data.chromosomes.length ||
          old.some((c, i) => c.name !== data.chromosomes[i].name || c.length !== data.chromosomes[i].length)) {
        throw new Error('Changed coordinate system or mismatched file. Use a new assembly ID.');
      }
    }
    if (sameContent(previous, data)) return;
  }
  writeFileSync(join(stage, name), text, { flag: 'wx' });
  changes.push(name);
}

// Keep memory bounded to the index and one assembly. Prepare every change
// before replacing any files. Install new definitions before their index.
function processCatalog(command, root, out, stage) {
  const fromSource = command === 'check' || command === 'build';
  const index = fromSource ? sourceIndex(root) : read(join(root, 'index.json'));
  const parsed = parseGenomeIndex(index);
  const indexText = encode(index, 'index.json');
  if (command !== 'verify') uniqueNames(parsed.ids);
  const changes = [];
  if (command === 'split') mkdirSync(join(stage, 'assemblies'));
  for (const id of parsed.ids) {
    const name = id + '.json';
    try {
      const data = fromSource ? sourceGenome(root, id) : read(join(root, name));
      // Validate what will be served. Serialization omits absent optional sections.
      const text = encode(data, name);
      const published = JSON.parse(text);
      parseSiteGenome(published, builtins.get(id) ?? id);
      if (command === 'split') splitGenome(stage, published);
      if (command === 'build') stageChange(out, stage, name, published, text, changes);
    } catch (error) {
      const location = fromSource ? join('assemblies', id) : name;
      throw new Error(location + ': ' + error.message);
    }
  }
  console.log('Validated %d assemblies across %d hubs.', parsed.ids.size, Object.keys(parsed.collections).length);
  if (command === 'check') return index;
  if (command === 'split') {
    splitIndex(stage, index, parsed);
    renameSync(stage, out);
    console.log('Created editable files in ' + out);
  }
  if (command === 'build') {
    stageChange(out, stage, 'index.json', index, indexText, changes);
    if (!info(out)) mkdirSync(out);
    for (const name of changes) {
      renameSync(join(stage, name), join(out, name));
      console.log(name);
    }
    console.log('Updated %d %s.', changes.length, changes.length === 1 ? 'file' : 'files');
  }
}

export function catalog(command, input, output) {
  const root = realpathSync(directory(resolve(input)));
  if (!output) return processCatalog(command, root);

  const path = resolve(output);
  const existing = info(path);
  if (command === 'split' && existing) throw new Error('Choose a new source directory');
  const parent = realpathSync(dirname(path));
  const out = existing ? realpathSync(directory(path)) : join(parent, basename(path));
  if ((root + sep).startsWith(out + sep) || (out + sep).startsWith(root + sep)) {
    throw new Error('Source and published directories must be separate');
  }
  const stage = mkdtempSync(join(parent, '.eg3-build-'));
  try {
    processCatalog(command, root, out, stage);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// Stage new definitions beside the source tree. Never replace a curated
// assembly. If another hub already has one, share its existing ID.
export async function appendToHub(source, hubId, label, requests, load) {
  const root = resolve(source);
  const existing = info(root);
  const before = existing ? catalog('check', root) : { schemaVersion: 2, defaultHubId: hubId, hubs: [] };
  const index = structuredClone(before);
  let hub = index.hubs.find(h => h.id === hubId);
  const newHub = !hub;
  const hubFile = join('hubs', hubId + '.json');
  if (newHub) {
    if (info(join(root, hubFile))) throw new Error('Unlisted hub file already exists: ' + hubFile);
    hub = { id: hubId, label, species: [] };
    index.hubs.push(hub);
  }
  uniqueNames(index.hubs.map(h => h.id));
  const known = new Map();
  for (const h of before.hubs) {
    for (const species of h.species) {
      for (const id of species.assemblies) known.set(id, species);
    }
  }
  const listed = new Set(hub.species.flatMap(s => s.assemblies));
  const pending = [...requests].filter(([id]) => !listed.has(id));
  if (!pending.length) return console.log('All requested assemblies are already listed. No changes.');
  uniqueNames(new Set([...known.keys(), ...requests.keys()]));

  const stage = mkdtempSync(join(dirname(root), '.eg3-import-'));
  try {
    mkdirSync(join(stage, 'assemblies'));
    const added = [];
    const bySpecies = new Map(hub.species.map(s => [s.scientificName, s]));
    for (const [i, [id, name]] of pending.entries()) {
      console.log('[%d/%d] %s', i + 1, pending.length, id);
      let species = known.get(id);
      if (!species) {
        const folder = join('assemblies', id);
        if (info(join(root, folder))) throw new Error('Unlisted assembly folder already exists: ' + id);
        try {
          const imported = await load(id, name);
          parseSiteGenome(imported.data, id);
          encode(imported.data, id + '.json');
          splitGenome(stage, imported.data);
          imported.save?.();
          species = imported.species;
          added.push(folder);
        } catch (error) {
          throw new Error(id + ': ' + error.message);
        }
      }
      const group = species.scientificName && bySpecies.get(species.scientificName);
      if (group) group.assemblies.push(id);
      else {
        const entry = { ...species, name: name || species.name, assemblies: [id] };
        hub.species.push(entry);
        bySpecies.set(entry.scientificName, entry);
      }
    }
    const parsed = parseGenomeIndex(index);
    encode(index, 'index.json');
    splitIndex(stage, index, parsed);
    if (!existing) {
      if (info(root)) throw new Error('Source directory appeared during import');
      renameSync(stage, root);
    } else {
      // Long network imports must not overwrite a concurrent picker edit.
      if (!sameContent(before, sourceIndex(root)) || (newHub && info(join(root, hubFile))) ||
          added.some(folder => info(join(root, folder)))) {
        throw new Error('Source changed during import. Check your edits and retry.');
      }
      // Only the final rename replaces an existing file. On an I/O error
      // move our additions back out so a retry finds the original source.
      directory(join(root, 'assemblies'));
      const installed = [];
      const last = newHub ? 'index.json' : hubFile;
      try {
        if (newHub) added.push(hubFile);
        for (const path of added) {
          renameSync(join(stage, path), join(root, path));
          installed.push(path);
        }
        renameSync(join(stage, last), join(root, last));
      } catch (error) {
        for (const path of installed.reverse()) renameSync(join(root, path), join(stage, path));
        throw error;
      }
    }
    console.log('Added %d to %s. Kept %d existing entries.', pending.length, hub.label, listed.size);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
