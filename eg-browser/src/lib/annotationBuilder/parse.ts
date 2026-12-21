import { validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";

export type AnnotationRow = {
  chrom: string;
  start: number;
  end: number;
  line: string;
  geneId: string;
  symbol: string;
  transcript: string;
  strand: string;
};

type Format = "GTF" | "GFF3";
type Interval = { start: number; end: number; at: number };
type Gene = Interval & {
  chrom: string; strand: string; geneId: string; symbol?: string; geneType?: string; used?: boolean;
};
type Model = {
  at: number;
  chrom: string;
  strand: string;
  bounds?: Interval;
  parent?: string;
  geneId?: string;
  symbol?: string;
  geneType?: string;
  transcript?: string;
  transcriptType?: string;
  exons: Interval[];
  coding: Interval[];
  hasCds: boolean;
};

function fail(at: number, problem: string): never {
  throw new Error(`Line ${at}: ${problem}`);
}

function id(value: string | undefined, field: string, at: number) {
  if (!value || value === "." || /[\s,\p{Cc}]/u.test(value)) {
    fail(at, `Expected ${field} without spaces, commas or control characters.`);
  }
  return value;
}

// A sliced ID can otherwise keep the entire decoded input chunk alive in
// V8. Copy its characters into a small backing string before retaining it.
function detached(value: string) {
  return (" " + value).slice(1);
}

function decode(value: string, at: number) {
  try {
    return decodeURIComponent(value);
  } catch {
    fail(at, "Invalid percent escape in GFF3.");
  }
}

const attributeKeys = new Set([
  "gene_id", "gene_name", "gene_type", "gene_biotype", "transcript_type", "transcript_biotype",
  "transcript_id", "ID", "Name", "gene", "locus_tag", "biotype", "Parent", "Derives_from",
]);

// Repeated GENCODE tags are legal. Only keep the attributes used for gene models.
function attributes(text: string, format: Format, at: number) {
  const data: Record<string, string> = Object.create(null);
  let parents: string[] = [];
  function save(key: string, value: string) {
    if (/\p{Cc}/u.test(value)) fail(at, `Control character in ${key}.`);
    if (data[key] && data[key] !== value) fail(at, `Conflicting ${key} attributes.`);
    data[key] = detached(value);
  }
  if (format === "GTF") {
    // Semicolons and escaped quotes can occur inside a quoted attribute.
    const field = /\s*([^\s;=]+)\s+(?:"((?:[^"\\]|\\.)*)"|([^;\s"]+))\s*(?:;|$)/y;
    while (field.lastIndex < text.length) {
      const match = field.exec(text);
      if (!match) fail(at, "Expected GTF attributes such as gene_id \"G1\"; transcript_id \"T1\";");
      const [, key, quoted, plain] = match;
      if (attributeKeys.has(key)) save(key, quoted === undefined ? plain : quoted.replace(/\\(["\\])/g, "$1"));
    }
  } else {
    for (const part of text.split(";")) {
      if (!part.trim()) continue;
      const split = part.indexOf("=");
      if (split <= 0) fail(at, "Expected GFF3 attributes such as ID=T1;Parent=G1.");
      const key = part.slice(0, split).trim();
      if (!attributeKeys.has(key)) continue;
      const raw = part.slice(split + 1).trim();
      if (key === "Parent") {
        if (parents.length) fail(at, "Use one comma-separated Parent list.");
        parents = raw.split(",").map(p => id(detached(decode(p.trim(), at)), "a Parent ID", at));
      } else {
        save(key, decode(raw, at));
      }
    }
  }
  return { data, parents };
}

// Match the gene-level display classes used by prepare_gencode.py.
function category(type: string, hasCds: boolean) {
  if (/^(protein_coding|polymorphic_pseudogene|(IG|TR)_(C|D|J|LV|V)_gene)$/.test(type)) return "coding";
  if (type.includes("pseudogene")) return "pseudo";
  if (type === "TEC") return "problem";
  if (hasCds) return "coding";
  if (/rna$/i.test(type) || /^(antisense|processed_transcript|sense_intronic|sense_overlapping|non_coding|ribozyme)$/.test(type)) return "nonCoding";
  return "other";
}

function byStart(a: Interval, b: Interval) {
  return a.start - b.start || a.end - b.end;
}

// refBed has a single CDS interval intersected with the exon list. Reject
// unrepresentable models rather than filling missing exonic bases as coding.
function cdsRange(model: Model, transcript: string, start: number) {
  const parts = model.coding.sort(byStart);
  if (!parts.length) return [start, start];
  if (!model.hasCds) fail(parts[0].at, `Stop codon without CDS in ${transcript}.`);
  const left = parts[0].start;
  const right = parts.reduce((end, part) => Math.max(end, part.end), 0);
  let i = 0;
  for (const exon of model.exons) {
    let cursor = Math.max(left, exon.start);
    const end = Math.min(right, exon.end);
    if (cursor >= end) continue;
    while (i < parts.length && parts[i].start < end) {
      const part = parts[i++];
      if (part.start < exon.start || part.end > end) fail(part.at, `CDS outside an exon of ${transcript}.`);
      if (part.start > cursor) fail(part.at, `Gap in the coding sequence of ${transcript} within an exon.`);
      cursor = Math.max(cursor, part.end);
    }
    if (cursor !== end) fail(exon.at, `Incomplete CDS within an exon of ${transcript}.`);
  }
  if (i < parts.length) fail(parts[i].at, `CDS outside an exon of ${transcript}.`);
  return [left, right];
}

function row(key: string, model: Model, gene?: Gene): AnnotationRow {
  const { chrom, strand, at } = model;
  const geneId = id(gene?.geneId || model.geneId, "a gene ID", at);
  const transcript = id(model.transcript || key, "a transcript ID", at);
  const symbol = gene?.symbol || model.symbol || geneId;
  if (!model.exons.length) fail(at, `Transcript ${transcript} needs exon records. CDS alone cannot define its exons.`);
  const exons = model.exons.sort(byStart);
  const { start, end } = model.bounds ?? { start: exons[0].start, end: exons[exons.length - 1].end };
  let count = 0;
  for (const exon of exons) {
    if (exon.start < start || exon.end > end) fail(exon.at, `Exon outside transcript ${transcript}.`);
    const prev = exons[count - 1];
    if (prev && exon.start === prev.start && exon.end === prev.end) continue;
    if (prev && exon.start < prev.end) fail(exon.at, `Overlapping exons in ${transcript}.`);
    exons[count++] = exon;
  }
  exons.length = count;
  if (gene) {
    if (model.geneId && geneId !== model.geneId) fail(at, `Conflicting gene IDs for ${transcript}.`);
    if (gene.chrom !== chrom || gene.strand !== strand || start < gene.start || end > gene.end) {
      fail(at, `Transcript ${transcript} does not fit gene ${geneId} on the same sequence and strand.`);
    }
    gene.used = true;
  }
  const [left, right] = cdsRange(model, transcript, start);
  const type = gene?.geneType || model.geneType || "unknown";
  const txType = model.transcriptType || "unknown";
  const line = [
    chrom, start, end, left, right, strand, symbol, transcript,
    category(type === "unknown" ? txType : type, model.hasCds),
    exons.map(e => e.start).join(","), exons.map(e => e.end).join(","),
    `Gene ID:${geneId} Gene Type:${type} Transcript Type:${txType}`,
  ].join("\t");
  return { chrom, start, end, line, geneId, symbol, transcript, strand };
}

export function createParser() {
  let format: Format | undefined;
  let at = 0;
  let fasta = false;
  const genes = new Map<string, Gene>();
  const models = new Map<string, Model>();
  const proteins = new Map<string, string>();

  function push(raw: string) {
    at++;
    if (fasta) return;
    const line = raw.replace(/^\uFEFF|\r$/g, "");
    if (!line.trim()) return;
    if (line.startsWith("#")) {
      if (/^##gff-version\s/.test(line)) {
        if (!/^##gff-version\s+3\s*$/.test(line) || format === "GTF") fail(at, "Expected GFF3 or GTF.");
        format = "GFF3";
      } else if (line.trim() === "##FASTA" && format === "GFF3") fasta = true;
      return;
    }
    const fields = line.split("\t");
    if (fields.length !== 9) fail(at, "Expected nine tab-separated GTF or GFF3 columns.");
    const [seq, , tag, a, b, , strand, , attrs] = fields;
    const feature = tag === "mRNA_TE_gene" ? "mRNA" : tag === "pseudogenic_exon" ? "exon" : tag;
    const isGene = /(^|_)(gene|pseudogene)$/.test(feature);
    const isTranscript = /(^|_)transcript$|RNA$/.test(feature);
    if (!isGene && !isTranscript && !["exon", "CDS", "stop_codon", "protein"].includes(feature)) return;

    const text = attrs.trim();
    const kind = /^[^=;\s]+=/.test(text) ? "GFF3" : "GTF";
    if (format && format !== kind) fail(at, "Use one annotation format throughout the file.");
    format = kind;
    const gff = format === "GFF3";
    const { data, parents } = attributes(text, format, at);
    if (feature === "protein") {
      if (gff && data.ID && data.Derives_from) proteins.set(data.ID, data.Derives_from);
      return;
    }
    const chrom = detached(gff ? decode(seq, at) : seq);
    const start = Number(a) - 1, end = Number(b);
    if (!validChromosomeName(chrom) || chrom === "." || chrom.startsWith("#")) fail(at, "Invalid sequence name.");
    if (!/^\d+$/.test(a) || !/^\d+$/.test(b) || start < 0 || start >= end || !Number.isSafeInteger(end)) {
      fail(at, "Expected positive one-based coordinates with start ≤ end.");
    }
    if (!/^[+.-]$/.test(strand)) fail(at, "Expected +, - or . for the strand.");
    const geneType = data.gene_type || data.gene_biotype;
    const symbol = data.gene_name || data.gene;
    if (isGene) {
      const key = gff ? id(data.ID, "a gene ID", at) : id(data.gene_id, "gene_id", at);
      if (genes.has(key)) fail(at, `Duplicate gene ID ${key}.`);
      genes.set(key, {
        chrom, strand, start, end, at, geneId: data.gene_id || key,
        symbol: symbol || data.Name || data.locus_tag,
        geneType: geneType || data.biotype || (feature === "pseudogene" ? feature : undefined),
      });
      return;
    }

    const segment = { start, end, at };
    const keys = !gff ? [id(data.transcript_id, "transcript_id", at)]
      : isTranscript ? [id(data.ID, "a transcript ID", at)] : parents;
    if (!keys.length) fail(at, `Expected Parent on the GFF3 ${feature}.`);
    for (const key of keys) {
      let model = models.get(key);
      if (!model) {
        model = { chrom, strand, at, exons: [], coding: [], hasCds: false };
        models.set(key, model);
      }
      if (model.chrom !== chrom || model.strand !== strand) fail(at, `Conflicting sequence or strand for ${key}.`);
      if (!gff || isTranscript) {
        if (data.gene_id && model.geneId && model.geneId !== data.gene_id) fail(at, `Conflicting gene IDs for ${key}.`);
        model.geneId ||= data.gene_id;
        model.symbol ||= symbol;
        model.geneType ||= geneType;
        model.transcriptType ||= data.transcript_type || data.transcript_biotype || data.biotype;
      }
      if (isTranscript) {
        if (model.bounds) fail(at, `Duplicate transcript ID ${key}.`);
        if (parents.length > 1) fail(at, `Transcript ${key} has multiple gene parents.`);
        model.parent = parents[0];
        model.transcript = data.transcript_id || key;
        if (gff && feature !== "mRNA" && feature !== "transcript") model.transcriptType ||= feature;
        model.bounds = segment;
      } else if (feature === "exon") {
        model.exons.push(segment);
      } else {
        model.hasCds ||= feature === "CDS";
        model.coding.push(segment);
      }
    }
  }

  function finish() {
    if (!format || !models.size) throw new Error("No transcripts found. Choose a GTF or GFF3 with exon records.");
    // TAIR assigns CDS records to both an mRNA and its derived protein.
    // Drop the protein only when each segment also belongs to that mRNA.
    for (const [protein, parent] of proteins) {
      const copy = models.get(protein);
      const target = models.get(parent);
      if (!copy || copy.bounds || copy.exons.length || !target?.bounds) continue;
      const shared = new Set(target.coding);
      if (copy.coding.every(part => shared.has(part))) models.delete(protein);
    }
    proteins.clear();
    const rows: AnnotationRow[] = [];
    let inferred = 0;
    for (const [key, model] of models) {
      if (format === "GFF3") {
        if (!model.bounds) fail(model.at, `No GFF3 transcript record for Parent=${key}.`);
        if (genes.has(key)) fail(model.at, `ID ${key} identifies both a gene and a transcript.`);
        if (model.parent && !genes.has(model.parent)) fail(model.bounds.at, `Missing parent gene ${model.parent}.`);
      } else if (!model.bounds) inferred++;
      rows.push(row(key, model, genes.get(model.parent || model.geneId || "")));
      models.delete(key);
    }
    let unused = 0;
    for (const gene of genes.values()) if (!gene.used) unused++;
    genes.clear();
    const warnings: string[] = [];
    if (inferred) warnings.push(`Inferred bounds from exons for ${inferred} GTF transcript${inferred === 1 ? "" : "s"}.`);
    if (unused) warnings.push(`Skipped ${unused} gene${unused === 1 ? "" : "s"} without transcript models.`);
    return { rows, format, warnings };
  }

  return { push, finish };
}
