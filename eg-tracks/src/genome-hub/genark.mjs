const accession = /^(GC[AF])_(\d{3})(\d{3})(\d{3})\.[1-9]\d{0,8}$/;

/** @param {unknown} id */
export function isGenArkId(id) {
  return typeof id === 'string' && accession.test(id);
}

/** @param {string} id Versioned GenArk accession. */
export function genArkBase(id) {
  const parts = accession.exec(id);
  if (!parts) throw new Error('Expected a versioned GCA or GCF accession');
  return 'https://hgdownload.soe.ucsc.edu/hubs/' + parts.slice(1).join('/') + '/' + id + '/';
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
// This order drives the Genes menu and the choice of one initial track.
const geneModels = new Map([
  ['ncbiRefSeq', 'RefSeq'],
  ['ncbiGene', 'NCBI GenBank'],
  ['ensGene', 'Ensembl'],
  ['augustus', 'Augustus predictions'],
]);

/**
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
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

/**
 * @param {string} id
 * @param {Record<string, string>[]} lines
 * @param {string} name
 */
function bigBedStanza(id, lines, name) {
  const data = lines.find(item => item.track === name && item.bigDataUrl);
  if (!data || data.syntheticTrack === 'on') return;
  const path = data.bigDataUrl;
  if (/^bbi\/[A-Za-z0-9_.+-]+\.bb$/.test(path) && path.startsWith('bbi/' + id + '_')) return data;
}

/**
 * @param {string} id
 * @param {Record<string, string>[]} lines
 */
function geneTracks(id, lines) {
  const tracks = [];
  for (const [name, label] of geneModels) {
    const data = bigBedStanza(id, lines, name);
    if (data?.type !== 'bigGenePred' || !data.bigDataUrl.endsWith('.' + name + '.bb')) continue;
    /** @type {{ type: string, name: string, label: string, url: string, options?: { searchTrix: string } }} */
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

/**
 * @param {string} id
 * @param {Record<string, string>[]} lines
 */
function annotationTracks(id, lines) {
  const tracks = [];
  for (const [name, [label, color]] of intervals) {
    const data = bigBedStanza(id, lines, name);
    if (!data || !/^bigBed [3-6](?:\s|$)/.test(data.type)) continue;
    tracks.push({ type: 'bigbed', name, label, url: genArkBase(id) + data.bigDataUrl, options: { color, height: 40 } });
  }
  return tracks;
}

// UCSC publishes these Release 2 tracks under each human assembly's own
// directory. The gene files have extra indexes but no matching Trix files.
/**
 * @param {string} id
 * @param {Record<string, string>[]} lines
 */
function hprcTracks(id, lines) {
  const base = genArkBase(id) + 'contrib/hprc2annot/';
  const genes = [];
  for (const [name, label, file] of [
    ['hprcCatGenes', 'CAT Genes', 'catGenes.bb'],
    ['hprcLiftoffGenes', 'Liftoff Genes', 'liftoffGenes.bb'],
  ]) {
    const data = lines.find(item => item.track === name);
    if (data?.type === 'bigGenePred' && data.syntheticTrack !== 'on' &&
        data.bigDataUrl === 'contrib/hprc2annot/' + file) {
      genes.push({ type: 'biggenepred', name, label, url: base + file });
    }
  }
  const methylation = lines.find(item => item.track === 'hprcMethylation');
  const signals = methylation?.type === 'bigWig 0 100' && methylation.syntheticTrack !== 'on' &&
    methylation.bigDataUrl === 'contrib/hprc2annot/methylation.bw' ? [{
      type: 'bigwig', name: 'hprcMethylation', label: 'HPRC ONT methylation (%)',
      url: base + 'methylation.bw',
      options: { color: '#097994', height: 50, yScale: 'fixed', yMin: 0, yMax: 100 },
    }] : [];
  return { genes, signals };
}

/**
 * Read the hub and chromosome map. Callers validate the result with parseSiteGenome.
 * @param {(id: string, sizes?: boolean) => Promise<string>} read Read hub.txt by default, chromosome sizes when true.
 * @param {string} id Versioned GenArk accession.
 * @param {string} [label] Optional display name.
 */
export async function readGenArkAssembly(read, id, label) {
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
  const hprc = genome.taxId === '9606' ? hprcTracks(id, lines) : { genes: [], signals: [] };
  const genes = [...hprc.genes, ...geneTracks(id, lines)];
  const defaultTracks = [
    ruler,
    ...genes.slice(0, 1),
    ...hprc.signals,
    ...tracks.filter(track => track.name === 'simpleRepeat'),
  ];
  return {
    species: { name, scientificName: genome.scientificName, assemblies: [id] },
    data: {
      id, name, defaultRegion: genome.defaultPos, chromosomes,
      twoBitURL: genArkBase(id) + genome.twoBitPath,
      defaultTracks,
      annotationTracks: {
        Ruler: [ruler],
        ...(genes.length ? { Genes: genes } : {}),
        ...(hprc.signals.length ? { HPRC: hprc.signals } : {}),
        'Genome Annotation': tracks,
      },
      publicHubList: [], publicHubData: {}, cytobands: {},
    },
  };
}
