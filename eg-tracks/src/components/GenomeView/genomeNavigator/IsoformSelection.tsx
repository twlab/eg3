import { useEffect, useState } from "react";
import Gene from "../../../models/Gene";
import { bigGenePredIsoforms } from "../../../geneSearch/bigGenePredIsoforms";
import { loadIsoforms } from "../../../geneSearch/isoforms";
import { referenceGenes } from "../../../geneSearch/query";
import { displayChrom, position, type Match, type TrixMatch } from "../../../geneSearch/sources";
import GeneStructure from "./GeneStructure";
import "./IsoformSelection.css";

interface IsoformSelectionProps {
  genomeConfig: any;
  geneName: string;
  onGeneSelected: (gene: Gene) => void;
  simpleMode: boolean;
  color: string;
  background: string;
  match?: Match;
  trix?: TrixMatch;
  onBack?: () => void;
}

const PAGE = 30;
const coord = (gene: Gene) => position(gene.locus.chr, gene.locus.start, gene.locus.end);
function description(gene: Gene) {
  const text = gene.description || "";
  if (typeof text !== "string") return "";
  if (text.startsWith("{")) {
    try {
      const value = JSON.parse(text)?.description;
      if (typeof value === "string") return value;
    } catch { /* refBed also accepts unstructured descriptions */ }
  }
  return text;
}

// The public reference endpoint can return more than one collection and
// chromosome. Never squeeze distinct chromosomes onto the same drawing scale.
function TranscriptList({ genes, dark, simpleMode, onSelect }: {
  genes: Gene[]; dark: boolean; simpleMode: boolean; onSelect: (gene: Gene) => void;
}) {
  const [preview, setPreview] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [focusIndex, setFocusIndex] = useState(-1);
  const current = genes[preview] ?? genes[0];
  const spans = new Map<string, { start: number; end: number }>();
  for (const { locus } of genes) {
    const prior = spans.get(locus.chr) ?? locus;
    spans.set(locus.chr, { start: Math.min(prior.start, locus.start), end: Math.max(prior.end, locus.end) });
  }
  const info = description(current);
  return <>
    <div className="eg-iso-detail">
      <div className="eg-iso-title">
        <strong>{current.id || current.name}</strong>
        <span>{coord(current)} ({current.strand})</span>
      </div>
      <GeneStructure gene={current} start={current.locus.start} end={current.locus.end} dark={dark} detail />
      <div className="eg-iso-key">
        <span>{(current.locus.end - current.locus.start).toLocaleString("en-US")} bp</span>
        <span><i />Coding exon</span><span><i />UTR / noncoding</span>
      </div>
      {info && <div className="eg-iso-info" title={info}>{info}</div>}
    </div>
    <div className="eg-iso-heading">
      <strong>{genes.length} isoform{genes.length === 1 ? "" : "s"}</strong>
      <span>{simpleMode ? "Select a transcript" : "Select a transcript to jump"}</span>
    </div>
    <div className="eg-iso-list">
      {genes.slice(0, limit).map((gene, i) => (
        <button type="button" key={i} autoFocus={i === focusIndex} data-preview={current === gene}
          onFocus={() => setPreview(i)} onMouseEnter={() => setPreview(i)}
          onClick={() => onSelect(gene)}>
          <span>
            <strong>{gene.id || gene.name}</strong>
            <small>{gene.collection} · {coord(gene)}</small>
          </span>
          <GeneStructure gene={gene} {...spans.get(gene.locus.chr)!} dark={dark} />
          <span>{gene.strand}</span>
        </button>
      ))}
      {genes.length > limit && <button type="button" className="eg-genes-more"
        onClick={event => {
          // The paging button can disappear. Continue at the first new transcript.
          setFocusIndex(event.detail === 0 ? limit : -1);
          setLimit(n => n + PAGE);
        }}>Show more isoforms ({genes.length - limit})</button>}
    </div>
  </>;
}

export default function IsoformSelection({
  genomeConfig, geneName, onGeneSelected, color, background, match, trix, onBack, simpleMode,
}: IsoformSelectionProps) {
  const [genes, setGenes] = useState<Gene[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const genome = genomeConfig.genome.getName();
  const chromosomes = genomeConfig.navContext._featuresForChr;
  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    setGenes(undefined);
    setFailed(false);
    async function load() {
      if (trix) return bigGenePredIsoforms(trix, chromosomes, signal);
      if (match) return loadIsoforms(match, signal);
      const rows = await referenceGenes(genome, geneName, true, signal);
      return rows.flatMap(record => {
        const chrom = displayChrom(record.chrom, chromosomes);
        return chrom ? [new Gene({ ...record, chrom })] : [];
      });
    }
    load().then(result => {
      if (!signal.aborted) setGenes(result);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => ctrl.abort();
  }, [genome, chromosomes, geneName, match, trix, retry]);

  const dark = color?.toLowerCase() === "#e2e8f0" || color === "white";
  return (
    <div className={"eg-iso" + (dark ? " eg-genes-dark" : "")} style={{ color, background }}>
      <div className="eg-iso-bar">
        {onBack && <button type="button" onClick={onBack}>‹ Results</button>}
        <strong>{trix && genes?.length && genes.every(g => g.name === genes[0].name) ? genes[0].name : geneName}</strong>
        {match && <span>{position(match.chr, match.hit.start, match.hit.end)}</span>}
        <span aria-live="polite" className="eg-genes-hint">
          {!!genes?.length && `${genes.length} isoform${genes.length === 1 ? "" : "s"} for ${geneName}. Select a transcript.`}
        </span>
      </div>
      {failed ? <div role="alert">Could not load transcripts.{" "}
        {trix && "Check the BigBed name index and matching Trix files. "}
        <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>
        : !genes ? <div role="status">Loading transcripts…</div>
        : !genes.length ? <div role="status">{trix
          ? "No matching transcripts on this assembly. Check the BigBed and Trix files."
          : match
          ? "No matching transcripts. Check that the refBed and both indexes are from the same release."
          : "No transcripts in this genome for " + geneName + "."}</div>
        : <TranscriptList simpleMode={simpleMode} genes={genes} dark={dark} onSelect={onGeneSelected} />}
    </div>
  );
}
