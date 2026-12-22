import { useState } from "react";
import type { IGenome } from "wuepgg3-track";
import { annotationChanges, geneRows, newGene, type GeneRow, type GenomeAnnotationChange } from "./genomeAnnotations";
import "./genomeAnnotations.css";

export type { GenomeAnnotationChange };

interface EditorProps {
  genome: IGenome;
  onChange: (value: GenomeAnnotationChange) => void;
}

export default function GenomeAnnotationsEditor({ genome, onChange }: EditorProps) {
  const [original] = useState(() => geneRows(genome));
  const [rows, setRows] = useState(original ?? []);
  const [editing, setEditing] = useState<number>();
  const [error, setError] = useState("");

  function change(i: number, patch: Partial<GeneRow>) {
    const next = [...rows];
    next[i] = { ...next[i], ...patch };
    const result = annotationChanges(genome, original ?? [], next);
    setRows(next);
    setError(result.error ?? "");
    onChange(result);
  }

  if (!original) return <p>This genome uses nested gene groups. Edit them in the assembly JSON.</p>;

  return <section className="eg-annotation-editor" aria-label="Gene annotations">
    <div className="gae-title">
      <h3>Gene annotations</h3>
      <button type="button" className="eg-action eg-outline" disabled={!!error} onClick={() => {
        change(rows.length, newGene());
        setEditing(rows.length);
      }}>Add refBed</button>
    </div>
    <p>Public refBed files stay with this assembly. Local files belong to individual sessions.</p>
    {original.length < (genome.annotationTracks?.Genes?.length ?? 0) &&
      <p>Other formats, private links and ambiguous entries stay unchanged.</p>}
    {rows.map((row, i) => {
      const label = row.label.trim() || "New refBed";
      const update = (patch: Partial<GeneRow>) => change(i, patch);
      const expanded = !row.removed && editing === i;
      return <div className="gae-track" key={i}>
        <div className="gae-title">
          <div>
            <strong>{label}</strong>
            <p>{row.removed ? "Removed on save"
              : [row.searchable ? "Searchable" : "Display only", row.open ? "Open by default" : "In Annotation Tracks"].join(" · ")}</p>
          </div>
          {row.removed ? <button type="button" className="eg-action eg-outline" disabled={!!error} aria-label={"Undo removal of " + label}
            onClick={() => { update({ removed: false }); setEditing(i); }}>Undo</button> : <>
            <button type="button" className="eg-action eg-outline" disabled={!!error} aria-expanded={expanded} aria-label={(expanded ? "Collapse " : "Edit ") + label}
              onClick={() => setEditing(expanded ? undefined : i)}>{expanded ? "Collapse" : "Edit"}</button>
            <button type="button" className="eg-action eg-outline" aria-label={"Remove " + label} onClick={() => update({ removed: true })}>Remove</button>
          </>}
        </div>
        {expanded && <div className="gae-fields">
          <label>Track label
            <input autoFocus maxLength={120} value={row.label} onChange={e => update({ label: e.target.value })} />
          </label>
          <label>refBed URL
            <input type="url" autoComplete="off" spellCheck={false} value={row.url}
              placeholder="https://example.org/genes.refbed.gz" onChange={e => update({ url: e.target.value })} />
          </label>
          <div className="gae-flags">
            <label><input type="checkbox" checked={row.open} onChange={e => update({ open: e.target.checked })} />Open by default</label>
            <label><input type="checkbox" checked={row.searchable} onChange={e => update({ searchable: e.target.checked })} />Enable gene search</label>
          </div>
          <p>Leave index URLs blank to append <code>.tbi</code>{row.searchable && <> and <code>.names.tsv.gz</code></>} to the refBed URL.</p>
          <label>Region index URL
            <input type="url" autoComplete="off" spellCheck={false} value={row.indexUrl}
              placeholder="Automatic (.tbi)" onChange={e => update({ indexUrl: e.target.value })} />
          </label>
          {row.searchable && <label>Gene search index URL
            <input type="url" autoComplete="off" spellCheck={false} value={row.searchIndex}
              placeholder="Automatic (.names.tsv.gz)" onChange={e => update({ searchIndex: e.target.value })} />
          </label>}
        </div>}
      </div>;
    })}
    {error && <p role={editing !== undefined && (!rows[editing].label.trim() || !rows[editing].url.trim()) ? "status" : "alert"}>
      {error}
    </p>}
  </section>;
}
