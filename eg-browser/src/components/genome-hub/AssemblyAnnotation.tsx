import { useRef } from "react";
import { ArrowPathIcon, CheckCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import type { useAnnotationBuilder } from "@/lib/annotationBuilder/useAnnotationBuilder";
import type { Chromosomes } from "@/lib/fastaBytes";

type Props = {
  job: ReturnType<typeof useAnnotationBuilder>;
  chromosomes: Chromosomes;
};

export default function AssemblyAnnotation({ job, chromosomes }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { file, result, progress, error, choose } = job;
  const ready = result && !error && !result.issue;

  return <section className="ab-genes" aria-label="Gene annotation">
    <input type="file" hidden ref={input} aria-label="Choose gene annotation"
      accept=".gtf,.gff,.gff3,.gtf.gz,.gff.gz,.gff3.gz"
      onChange={event => {
        const selected = event.target.files?.[0];
        if (selected) choose(selected, chromosomes);
        event.target.value = "";
      }} />
    {ready && <CheckCircleIcon aria-hidden />}
    <div role="status">
      <strong>{file?.name || "Gene annotation (optional)"}</strong>
      {!file && <p>Add searchable genes</p>}
      {progress && <p>{progress}</p>}
      {ready && <p>{result.format} · {result.transcripts.toLocaleString()} {result.transcripts === 1 ? "transcript" : "transcripts"} · {result.loci.toLocaleString()} {result.loci === 1 ? "locus" : "loci"}</p>}
    </div>
    {progress ? <button type="button" onClick={() => choose()}>Cancel</button> : <>
      <button type="button" onClick={() => input.current?.click()}
        title={file ? "Change annotation" : undefined} aria-label={file ? "Change annotation" : undefined}>
        {file ? <ArrowPathIcon aria-hidden /> : "Choose GTF or GFF3"}
      </button>
      {file && <button type="button" title="Remove annotation" aria-label="Remove annotation" onClick={() => choose()}>
        <XMarkIcon aria-hidden />
      </button>}
    </>}
  </section>;
}
