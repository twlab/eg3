import { type CSSProperties, useEffect, useRef, useState } from "react";
import { siteCatalog, type SiteCatalog } from "@/lib/genomeCatalog";
import { nativeCandidate, type NativeCandidate } from "./nativeLocusLink";
import { allele, baseSite, type OntResult, type SequenceRow } from "./sequence";

interface Props {
  row: SequenceRow;
  loaded?: OntResult;
  left?: number;
  pair?: string;
  onResult?: (data: OntResult) => void;
}

function LoadOnt({ candidate, c, catalog, onResult, loaded }: {
  candidate: NativeCandidate; c: number; catalog: SiteCatalog; loaded?: OntResult; onResult?: Props["onResult"];
}) {
  const [result, setResult] = useState<"Load ONT" | "Loading…" | "No data" | "Retry" | number>(loaded?.c === c ? loaded.value ?? "No data" : "Load ONT");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const locus = candidate.label + "#" + candidate.contig + ":" + (c + 1);

  async function load() {
    const request = new AbortController();
    current.current = request;
    setResult("Loading…");
    try {
      const { nativeMethylation } = await import("./nativeMethylationData");
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
      const data = await nativeMethylation(candidate, c, catalog, signal);
      if (request.signal.aborted) return;
      setResult(data?.value ?? "No data");
      if (data) onResult?.(data);
    } catch {
      if (!request.signal.aborted) setResult("Retry");
    }
  }

  if (typeof result === "number" || result === "No data") {
    const text = typeof result === "number" ? Number(result.toFixed(2)) + "%" : result;
    return <span title={"HPRC ONT methylation at " + locus} aria-live="polite"
      className={typeof result === "number" ? "eg-ont-score" : undefined}
      style={{ "--score": text } as CSSProperties}>{text}</span>;
  }
  const title = result + " · HPRC ONT methylation at " + locus;
  return <button className="eg-pg-native-action" type="button" title={title} aria-label={title}
    disabled={result === "Loading…"} aria-busy={result === "Loading…"} onClick={load}>{result}</button>;
}

export default function NativeMethylation({ row, left, pair, onResult, loaded }: Props) {
  if (left === undefined || !pair) return <>—</>;
  if (pair !== "CG") return <>No CpG</>;
  const candidate = nativeCandidate(row.lane, siteCatalog);
  if (!candidate || !siteCatalog) return <>—</>;
  const a = allele(row, baseSite(left));
  const b = allele(row, baseSite(left + 1));
  if (!a.native || !b.native || a.text !== "C" || b.text !== "G" || a.reverse !== b.reverse ||
      a.kind === "replacement" || b.kind === "replacement" ||
      (a.reverse ? b.native.end !== a.native.start : a.native.end !== b.native.start)) return <>—</>;
  // CG is its own reverse complement. The lower native offset is always C.
  const c = Math.min(a.native.start, b.native.start);
  if (c < candidate.start || c + 1 >= candidate.end) return <>—</>;
  return <LoadOnt key={[candidate.id, candidate.position, left, c].join("/")}
    candidate={candidate} c={c} loaded={loaded} catalog={siteCatalog} onResult={onResult} />;
}
