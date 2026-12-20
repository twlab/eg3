import { Copy, FeatureCard, FeatureLocation } from "../commonComponents/annotation/FeatureCard";
import type Gene from "../../../../models/Gene";
import GeneStructure from "../../genomeNavigator/GeneStructure";

interface GeneDetailProps {
  gene: Gene;
  track?: string;
  dark?: boolean;
  onClose: () => void;
  onShow3d?: () => void;
  onResize?: () => void;
}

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

export default function GeneDetail({ gene, track, dark, onClose, onShow3d, onResize }: GeneDetailProps) {
  const { chr, start, end } = gene.locus;
  const symbol = gene.name || gene.id;
  const link = gene.id && transcriptLink(String(gene.id));
  const { text, fields } = metadata(gene.description);
  return (
    <FeatureCard title={symbol || "Gene"} kind="gene" copyName={gene.name}
      track={track} dark={dark} onClose={onClose}>
      {link && <div className="eg-gene-row">
        <span>Transcript</span>
        <code>{gene.id}</code>
        <Copy value={String(gene.id)} field="transcript ID" />
        <a href={link.href} target="_blank" rel="noopener noreferrer">{link.name} ↗</a>
      </div>}
      {text && <p>{text}</p>}
      <FeatureLocation chr={chr} start={start} end={end} strand={gene.strand}
        transcriptionClass={gene.transcriptionClass} />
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
    </FeatureCard>
  );
}
