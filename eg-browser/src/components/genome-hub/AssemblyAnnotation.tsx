import { useRef } from "react";
import { ArrowDownTrayIcon, CheckCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { downloadAnnotation, type useAnnotationBuilder } from "@/lib/annotationBuilder/useAnnotationBuilder";
import type { Chromosomes } from "@/lib/fastaBytes";

type Props = {
  job: ReturnType<typeof useAnnotationBuilder>;
  chromosomes: Chromosomes;
  onRegion: (chrom: string, start: number, end: number) => void;
};

export default function AssemblyAnnotation({ job, chromosomes, onRegion }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { file, result, progress, error, label, setLabel, choose } = job;
  const problem = error || result?.issue;

  return <section className="ab-genes" aria-label="Gene annotation">
    <input type="file" hidden ref={input} aria-label="Choose gene annotation"
      accept=".gtf,.gff,.gff3,.gtf.gz,.gff.gz,.gff3.gz"
      onChange={event => {
        const selected = event.target.files?.[0];
        if (selected) choose(selected, chromosomes);
        event.target.value = "";
      }} />
    <div className="ab-genes-row">
      <div role="status">
        {result && !problem && <CheckCircleIcon aria-hidden />}
        <strong>{file?.name || "Gene annotation (optional)"}</strong>
        {!file && <p>Add gene search from a GTF or GFF3, plain or gzipped.</p>}
        {progress && <p>{progress}</p>}
        {result && !problem && <p>{result.format} · {result.transcripts.toLocaleString()} {result.transcripts === 1 ? "transcript" : "transcripts"} · {result.loci.toLocaleString()} {result.loci === 1 ? "locus" : "loci"}</p>}
      </div>
      {progress ? <button type="button" onClick={() => choose()}>Cancel</button> : <>
        <button type="button" onClick={() => input.current?.click()}>{file ? "Change annotation" : "Choose GTF or GFF3"}</button>
        {file && <button type="button" title="Remove annotation" aria-label="Remove annotation" onClick={() => choose()}>
          <XMarkIcon aria-hidden />
        </button>}
      </>}
    </div>
    {problem && <div className="ab-error" role="alert">{problem} Change or remove the annotation to continue.</div>}
    {result && !problem && <>
      <div className="ab-genes-row">
        <label>Track label
          <input value={label} maxLength={120} required onChange={e => setLabel(e.target.value)} />
        </label>
        <button type="button" title="Set the opening region to the first matching transcript"
          onClick={() => onRegion(result.previewChrom, result.preview.start + 1, result.preview.end)}>
          Start at {result.preview.symbol}
        </button>
        <button type="button" onClick={() => downloadAnnotation(result.archive)}>
          <ArrowDownTrayIcon aria-hidden />Track ZIP
        </button>
      </div>
      {!label.trim() && <div className="ab-error" role="alert">Enter a track label.</div>}
      {result.warnings.map(warning => <p key={warning}>{warning}</p>)}
    </>}
  </section>;
}
