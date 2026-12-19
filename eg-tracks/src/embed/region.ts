import type { GenomeConfig } from "../models/genomes/GenomeConfig";

/** The small viewer shows a single contig. Never silently clip a requested locus. */
export function parseRegion(config: GenomeConfig, input: string) {
  const match = /^(.+):\s*((?:\d{1,3}(?:,\d{3})+|\d+))\s*-\s*((?:\d{1,3}(?:,\d{3})+|\d+))$/.exec(input.trim());
  if (!match) throw new RangeError("Enter a region such as chr17:7660000-7690000.");
  const [, chr, from, to] = match;
  const chromosome = config.genome.getChromosome(chr);
  if (!chromosome?.getLength) throw new RangeError("Unknown chromosome for this assembly.");
  const length = Number(chromosome.getLength());
  const start = Number(from.replace(/,/g, ""));
  const end = Number(to.replace(/,/g, ""));
  if (start < 1 || end < start || end > length) {
    throw new RangeError(`Use coordinates from 1 to ${length} in increasing order.`);
  }
  const region = `${chr}:${start}-${end}`;
  if (!config.navContext.parse(region)) throw new RangeError("Region is unavailable.");
  return { chr, start, end, length, region };
}

export function moveRegion(locus: ReturnType<typeof parseRegion>, scale: number, pan = 0) {
  const { chr, start, end, length } = locus;
  const width = end - start + 1;
  const span = Math.min(length, Math.max(1, Math.round(width * scale)));
  const offset = Math.round((width - span) / 2) + Math.sign(pan) * Math.ceil(width * Math.abs(pan));
  const first = Math.min(length - span + 1, Math.max(1, start + offset));
  return `${chr}:${first}-${first + span - 1}`;
}
