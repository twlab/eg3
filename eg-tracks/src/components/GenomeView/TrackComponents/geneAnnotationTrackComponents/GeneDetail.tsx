import { useEffect, useRef, useState } from "react";
import { position } from "../../../../geneSearch/sources";
import type Gene from "../../../../models/Gene";
import GeneStructure from "../../genomeNavigator/GeneStructure";
import "./GeneDetail.css";

interface GeneDetailProps {
  gene: Gene;
  track?: string;
  dark?: boolean;
  onClose: () => void;
  onShow3d?: () => void;
  onResize?: () => void;
}

const bp = new Intl.NumberFormat("en-US");

function transcriptLink(id: string) {
  if (/^ENS/i.test(id)) return { name: "Ensembl", href: "https://www.ensembl.org/Multi/Search/Results?q=" + encodeURIComponent(id) };
  return { name: "NCBI", href: "https://www.ncbi.nlm.nih.gov/gene/?term=" + encodeURIComponent(id.split(".")[0]) };
}

function fieldUrl(key: string, value: string) {
  const id = encodeURIComponent(value);
  if (key.startsWith("Ensembl ") && value.startsWith("ENS")) return transcriptLink(value).href;
  if (key === "NCBI id") return "https://www.ncbi.nlm.nih.gov/nuccore/" + id;
  if (key === "NCBI gene" && /^(?:GeneID:)?[0-9]+$/.test(value)) {
    return "https://www.ncbi.nlm.nih.gov/gene/" + value.replace(/^GeneID:/, "");
  }
  if (key === "NCBI protein") return "https://www.ncbi.nlm.nih.gov/protein/" + id;
}

function label(value: unknown): string {
  if (value == null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

// refBed column 12 accepts plain descriptions, MANE records and custom JSON.
function metadata(description: unknown) {
  let data = description;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { /* Plain text. */ }
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const { description: text, ...attributes } = data as Record<string, unknown>;
    return { text: label(text), fields: Object.entries(attributes) };
  }
  return { text: label(data), fields: [] };
}

function Copy({ value, field }: { value: string; field: string }) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Copied");
    } catch {
      setFeedback("Select the text to copy");
    }
  }
  const title = "Copy " + field;
  return (
    <button type="button" className="eg-gene-copy" onClick={copy} aria-label={title} title={title}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="7" y="7" width="10" height="11" rx="2" />
        <path d="M4 13H3a1 1 0 0 1-1-1V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1" />
      </svg>
      {feedback && <span role="status">{feedback}</span>}
    </button>
  );
}

export default function GeneDetail({ gene, track, dark, onClose, onShow3d, onResize }: GeneDetailProps) {
  const { chr, start, end } = gene.locus;
  const symbol = gene.name || gene.id;
  const coordinates = position(chr, start, end);
  const link = gene.id && transcriptLink(String(gene.id));
  const { text, fields } = metadata(gene.description);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, [gene]);

  return (
    <section className="eg-gene-detail" data-dark={dark || undefined}
      role="dialog" aria-label={(symbol || "Gene") + " details"}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}>
      <div className="eg-gene-title">
        <strong title={symbol}>{symbol || "Gene"}</strong>
        {gene.name && <Copy value={gene.name} field="gene symbol" />}
        <span title={track}>{track}</span>
        <button type="button" ref={close} aria-label="Close gene details" title="Close (Esc)" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 4l12 12M4 16L16 4" />
          </svg>
        </button>
      </div>
      <div className="eg-gene-body">
        {link && <div className="eg-gene-row">
          <span>Transcript</span>
          <code>{gene.id}</code>
          <Copy value={String(gene.id)} field="transcript ID" />
          <a href={link.href} target="_blank" rel="noopener noreferrer">{link.name} ↗</a>
        </div>}
        {text && <p>{text}</p>}
        <div className="eg-gene-row">
          <span>Location</span>
          <code>{coordinates}</code>
          <Copy value={coordinates} field="coordinates" />
        </div>
        <div className="eg-gene-metrics">
          {bp.format(end - start)} bp
          {gene.strand === "+" && " · Forward strand (+)"}
          {gene.strand === "-" && " · Reverse strand (−)"}
          {gene.transcriptionClass && " · " + gene.transcriptionClass}
        </div>
        <div className="eg-gene-diagram">
          <GeneStructure gene={gene} start={start} end={end} detail dark={dark} />
          <div><span>Coding exon</span><span>UTR or noncoding</span></div>
        </div>
        {fields.length > 0 && <details onToggle={onResize}>
          <summary>Annotation details</summary>
          <dl>{fields.map(([key, raw]) => {
            const value = label(raw);
            const url = value && fieldUrl(key, value);
            return <div key={key}>
              <dt>{key === "maneStat" ? "MANE transcript status" : key}</dt>
              <dd>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{value} ↗</a> : value || "—"}</dd>
            </div>;
          })}</dl>
        </details>}
        {onShow3d && <button type="button" onClick={onShow3d}>Show in 3D</button>}
      </div>
    </section>
  );
}
