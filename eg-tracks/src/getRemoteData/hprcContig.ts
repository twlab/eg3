import { genArkBase, isGenArkId } from "../genome-hub/genark.mjs";

// Live views and manually added tracks can omit display options. Recognize
// only UCSC's exact, versioned Release 2 track URLs.
export function isHprcTrack(url: string | Blob, type: "bigwig" | "biggenepred") {
  if (typeof url !== "string") return false;
  const match = /\/(GCA_[^/]+)\/contrib\/hprc2annot\/([^/]+)$/.exec(url);
  if (!match || !isGenArkId(match[1])) return false;
  const file = match[2];
  if (type === "bigwig" ? file !== "methylation.bw" : !["catGenes.bb", "liftoffGenes.bb"].includes(file)) return false;
  return url === genArkBase(match[1]) + "contrib/hprc2annot/" + file;
}

// UCSC's HPRC R2 hub can mix GenBank names (CAT) and PanSN names
// (Liftoff and ONT). Keep exact matches and accept only one complete
// versioned sequence accession. Never infer a phase from the sample name.
export function hprcContig(chr: string, references: object) {
  if (Object.prototype.hasOwnProperty.call(references, chr)) return chr;
  if (!/^[A-Z]{1,6}[0-9]+\.[0-9]+$/.test(chr)) return undefined;
  const matches = Object.keys(references).filter(name =>
    /^(?:HG|NA)[0-9]+#[12]#([^#]+)$/.exec(name)?.[1] === chr
  );
  if (matches.length > 1) throw new Error("Ambiguous HPRC sequence " + chr);
  return matches[0];
}
