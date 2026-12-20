import Gene from "../models/Gene";

// Both the track and search results use the refBed column order. The
// coordinate reader supplies the assembly's chromosome name separately.
export function refBedGene(
  fields: { [column: number]: string }, chrom: string, start: number, end: number, collection?: string,
) {
  return new Gene({
    chrom, txStart: start, txEnd: end, collection,
    id: fields[7], name: fields[6], strand: fields[5],
    cdsStart: Number.parseInt(fields[3], 10),
    cdsEnd: Number.parseInt(fields[4], 10),
    transcriptionClass: fields[8], exonStarts: fields[9], exonEnds: fields[10],
    description: fields[11] || "",
  });
}

// MANE links two transcript accessions and their protein IDs in column 12.
// An alias identifies a transcript within a locus, never a new transcript.
export function matchesTranscript(gene: Gene, matched: string) {
  const target = matched.toLowerCase();
  if (gene.id?.toLowerCase() === target) return true;
  if (!gene.description?.startsWith("{")) return false;
  try {
    const fields = JSON.parse(gene.description);
    return !!fields?.maneStat &&
      ["Ensembl id", "NCBI id", "Ensembl protein", "NCBI protein"].some(key =>
        typeof fields[key] === "string" && fields[key].toLowerCase() === target);
  } catch {
    return false;
  }
}

function geneId(description = "") {
  const id = description.match(/^Gene ID:(\S+)/)?.[1];
  if (id) return id;
  if (description.startsWith("{")) {
    try {
      const field = JSON.parse(description)?.["Ensembl gene"];
      if (typeof field === "string") return field;
    } catch {
      // Free text is valid in the last column.
    }
  }
  return "";
}

export function fromLocus(
  line: string, match: import("./sources").Match,
): Gene | undefined {
  const { source, hit, chr } = match;
  const fields = line.split("\t");
  const start = Number(fields[1]), end = Number(fields[2]);
  if (fields.length < 11 || fields[0] !== hit.chrom || fields[6] !== hit.symbol ||
      fields[5] !== hit.strand || geneId(fields[11]) !== hit.geneId ||
      !(start >= hit.start && end <= hit.end && end > start)) return;
  return refBedGene(fields, chr, start, end, source.label);
}
