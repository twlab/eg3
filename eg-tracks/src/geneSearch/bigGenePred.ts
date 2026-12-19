import Gene from "../models/Gene";

interface BigGenePredFeature {
  start: number;
  end: number;
  rest?: string;
}

function usable(value?: string) {
  return value && !/^(?:\.|-|n\/a|none)$/i.test(value) ? value : "";
}

// @gmod/bbi has already decoded chrom, start and end. The remaining BED12+8
// fields begin with the transcript ID. Block offsets are genomic on BOTH strands.
export function bigGenePredGene(
  feature: BigGenePredFeature, chrom: string, collection?: string,
): Gene | undefined {
  const { start, end, rest } = feature;
  if (!rest || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end <= start || !chrom) return;
  const fields = rest.split("\t");
  if (fields.length < 17) return;
  const [id, , strand, thickStart, thickEnd, , count, sizes, offsets, name2,
    , , , type, geneName, geneName2, geneType, description] = fields;
  if (!id || !/^[+.-]$/.test(strand) ||
      ![thickStart, thickEnd, count].every(n => /^\d+$/.test(n) && Number.isSafeInteger(+n))) return;
  let cdsStart = +thickStart, cdsEnd = +thickEnd;
  if (cdsStart === 0 && cdsEnd === 0) cdsStart = cdsEnd = start;
  if (cdsStart < start || cdsEnd > end || cdsEnd < cdsStart) return;

  const lengths = sizes.replace(/,$/, "").split(",");
  const starts = offsets.replace(/,$/, "").split(",");
  if (!+count || lengths.length !== +count || starts.length !== +count) return;
  const exonStarts: number[] = [], exonEnds: number[] = [];
  for (let i = 0; i < +count; i++) {
    if (!/^\d+$/.test(starts[i]) || !/^\d+$/.test(lengths[i])) return;
    const left = start + +starts[i], right = left + +lengths[i];
    if (left < (exonEnds[i - 1] ?? start) || left >= right || right > end) return;
    exonStarts.push(left);
    exonEnds.push(right);
  }

  const name = usable(name2) || usable(geneName2) || usable(geneName) || id;
  const detail = [usable(description), usable(geneName) && geneName !== name && geneName !== id
    ? "Gene ID: " + geneName : "", usable(type) || usable(geneType)].filter(Boolean);
  return new Gene({
    id, name, chrom, strand, txStart: start, txEnd: end, cdsStart, cdsEnd,
    exonStarts: exonStarts.join(","), exonEnds: exonEnds.join(","), collection,
    transcriptionClass: /pseudo/i.test(type + " " + geneType) ? "pseudo"
      : cdsStart < cdsEnd ? "coding" : "nonCoding",
    description: detail.join(" · "),
  });
}
