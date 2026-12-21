import { useEffect, useRef, useState, type ReactNode } from "react";
import { position } from "../../../../../geneSearch/sources";
import "../../geneAnnotationTrackComponents/GeneDetail.css";

const bp = new Intl.NumberFormat("en-US");

export function Copy({ value, field }: { value: string; field: string }) {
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

interface CardProps {
  title: string;
  kind: "gene" | "peak" | "segment" | "image" | "feature" | "repeat" | "variant";
  copyName?: string;
  track?: string;
  dark?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function FeatureCard({ title, kind, copyName, track, dark, onClose, children }: CardProps) {
  const close = useRef<HTMLButtonElement>(null);
  const interval = kind === "feature" || kind === "repeat" || kind === "variant";
  useEffect(() => { close.current?.focus({ preventScroll: true }); }, [title, track]);

  return (
    <section className="eg-gene-detail" data-dark={dark || undefined}
      role="dialog" aria-label={title + " details"}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}>
      <div className="eg-gene-title" data-interval={interval ? (title.length > 18 ? "long" : "short") : undefined}>
        <strong title={title}>{title}</strong>
        {copyName && <Copy value={copyName} field={kind === "gene" ? "gene symbol" : kind + " name"} />}
        <span title={track}>{track}</span>
        <button type="button" ref={close} aria-label={`Close ${kind} details`} title="Close (Esc)" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M4 4l12 12M4 16L16 4" />
          </svg>
        </button>
      </div>
      <div className="eg-gene-body">
        {children}
      </div>
    </section>
  );
}

export function FeatureIdentifier({ id }: { id: string }) {
  const ensembl = id.startsWith("ENS");
  const url = ensembl
    ? "https://www.ensembl.org/Multi/Search/Results?q=" + encodeURIComponent(id)
    : "https://www.ncbi.nlm.nih.gov/gene/?term=" + encodeURIComponent(id.split(".")[0]);

  return (
    <div className="eg-gene-row">
      <span>ID</span>
      <code>{id}</code>
      <Copy value={id} field="feature ID" />
      <a href={url} target="_blank" rel="noopener noreferrer">{ensembl ? "Ensembl" : "NCBI"} ↗</a>
    </div>
  );
}

export function FeatureLocation({ chr, start, end, strand, transcriptionClass }: {
  chr: string;
  start: number;
  end: number;
  strand?: string;
  transcriptionClass?: string;
}) {
  const coordinates = position(chr, start, end);
  return (
    <>
      <div className="eg-gene-row">
        <span>Location</span>
        <code>{coordinates}</code>
        <Copy value={coordinates} field="coordinates" />
      </div>
      <div className="eg-gene-metrics">
        {bp.format(end - start)} bp
        {strand === "+" && " · Forward strand (+)"}
        {strand === "-" && " · Reverse strand (−)"}
        {transcriptionClass && " · " + transcriptionClass}
      </div>
    </>
  );
}
