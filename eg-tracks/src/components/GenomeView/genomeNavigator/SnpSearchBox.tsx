import React, { useEffect, useId, useRef, useState } from "react";
import type NavigationContext from "../../../models/NavigationContext";
import type { GenomeConfig } from "../../../models/genomes/GenomeConfig";
import type { GenomeCoordinate } from "../../../types/track-container";
import { isSnpSearchConfig } from "../../../genome-hub/snpSearch";
import { lookupSnp, snpTarget, VariantLookupError, type SnpMapping, type SnpResult } from "../../../geneSearch/variation";
import "./SnpSearchBox.css";

interface Props {
  genomeConfig: GenomeConfig;
  navContext: NavigationContext;
  onRegionSelected: (query: string | GenomeCoordinate, highlightSearch: boolean) => void;
  handleCloseModal: () => void;
  doHighlight: boolean;
  color?: string;
  background?: string;
  customButton?: React.ElementType;
}

export default function SnpSearchBox(props: Props) {
  const { genome, snpSearch } = props.genomeConfig;
  if (!isSnpSearchConfig(snpSearch, genome.getName())) return null;
  return <Search key={[genome.getName(), snpSearch.species, snpSearch.assembly].join("/")}
    {...props} assembly={snpSearch.assembly} />;
}

function Search({ genomeConfig, navContext, assembly, onRegionSelected, handleCloseModal,
  doHighlight, customButton: Button }: Props & { assembly: string }) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<SnpResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const errorId = useId();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function reset() {
    pending.current?.abort();
    setBusy(false);
    setError("");
    setResult(undefined);
  }

  async function search() {
    reset();
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    try {
      const data = await lookupSnp(genomeConfig, value, request.signal);
      if (!request.signal.aborted) setResult(data);
    } catch (e) {
      if (!request.signal.aborted) {
        setError(e instanceof VariantLookupError ? e.message : "Could not reach Ensembl. Try again later.");
      }
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  function jump(mapping: SnpMapping) {
    const target = snpTarget(navContext, mapping);
    if (!target) {
      setError("This location is outside the current region set.");
      return;
    }
    setError("");
    onRegionSelected(target, doHighlight);
    handleCloseModal();
  }

  const goLabel = <>Go<span className="eg-snp-hint"> to SNP search results</span></>;
  return (
    <div className="eg-snp-search">
      <div className="eg-snp-input">
        <input type="text" aria-label="SNP ID" placeholder="SNP ID, e.g. rs7412" value={value}
          aria-describedby={error ? errorId : undefined}
          onChange={e => { reset(); setValue(e.target.value); }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void search();
            }
          }} />
        {Button ? <Button type="button" onClick={search} style={{ width: "fit-content", padding: "4px 6px" }} outlined>{goLabel}</Button>
          : <button type="button" className="btn btn-secondary btn-sm" onClick={search}>{goLabel}</button>}
      </div>
      {busy && <p role="status">Searching Ensembl…</p>}
      {error && <p id={errorId} role="alert">{error}</p>}
      {result && <div className="eg-snp-result" aria-live="polite">
        <div><strong>{result.name}</strong> · {assembly}</div>
        {result.mappings.map((m, i) => <div key={i}>
          <button type="button" onClick={() => jump(m)}>{m.chr}:{m.start}-{m.end}</button>
          {" "}{m.strand && "(" + m.strand + ") "}{m.alleles}
          {m.ancestral && <span> · Ancestral {m.ancestral}</span>}
        </div>)}
        {result.ambiguity && <div>Ambiguity code {result.ambiguity}</div>}
        {result.synonyms.length > 0 && <details><summary>Other IDs ({result.synonyms.length})</summary>
          {result.synonyms.join(", ")}</details>}
        {result.source && <div className="eg-snp-source">{result.source}</div>}
      </div>}
    </div>
  );
}
