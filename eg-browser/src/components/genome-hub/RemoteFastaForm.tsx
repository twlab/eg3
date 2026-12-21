import { useState } from "react";
import type { RemoteReference } from "@/lib/fastaBytes";
import "./remoteFastaForm.css";

type Props = {
  action: string;
  onSubmit: (reference: RemoteReference) => void;
  onCancel: () => void;
  busy: boolean;
};

export function RemoteFastaForm({ action, onSubmit, onCancel, busy }: Props) {
  const [url, setUrl] = useState("");
  const [fai, setFai] = useState("");
  const [gzi, setGzi] = useState("");

  return <form className="eg-reference-url" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    if (!url.trim() || busy) return;
    onSubmit({ url: url.trim(), fai: fai.trim() || undefined, gzi: gzi.trim() || undefined });
  }}>
    <label>FASTA URL
      <input type="text" inputMode="url" spellCheck={false} value={url} required disabled={busy}
        onChange={event => setUrl(event.target.value)} placeholder="https://…/genome.fa or s3://bucket/genome.fa.gz" />
    </label>
    <p>The server must allow <a href="https://epgg.github.io/use-the-browser/pick-genome#remote-fasta"
      target="_blank" rel="noopener noreferrer">byte ranges and CORS</a>. The Browser looks for .fai beside the FASTA and .gzi for BGZF.</p>
    <details>
      <summary>Custom index URLs</summary>
      <label>FASTA index URL (.fai)
        <input type="text" inputMode="url" spellCheck={false} value={fai} disabled={busy}
          onChange={event => setFai(event.target.value)} placeholder="Optional" />
      </label>
      <label>BGZF index URL (.gzi)
        <input type="text" inputMode="url" spellCheck={false} value={gzi} disabled={busy}
          onChange={event => setGzi(event.target.value)} placeholder="Only for BGZF" />
      </label>
    </details>
    <div>
      <button type="button" className="eg-action eg-outline" onClick={onCancel}>Cancel</button>
      <button type="submit" className="eg-action ab-primary" disabled={!url.trim() || busy}>
        {busy ? "Checking…" : action}
      </button>
    </div>
  </form>;
}
