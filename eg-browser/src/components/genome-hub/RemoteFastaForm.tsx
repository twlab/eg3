import { useState } from "react";
import type { RemoteReference } from "@/lib/fastaBytes";
import { savedPublicFasta } from "@/lib/savedPublicFasta";
import { PublicFastaChoice } from "./PublicFastaChoice";
import "./remoteFastaForm.css";

type Props = {
  action: string;
  onSubmit: (reference: RemoteReference, remember: boolean) => void;
  allowSave?: boolean;
  saving?: boolean;
  onCancel: () => void;
  busy: boolean;
};

export function RemoteFastaForm({ action, onSubmit, onCancel, busy, allowSave, saving }: Props) {
  const [url, setUrl] = useState("");
  const [fai, setFai] = useState("");
  const [gzi, setGzi] = useState("");

  const [remember, setRemember] = useState(false);
  const input = { url: url.trim(), fai: fai.trim() || undefined, gzi: gzi.trim() || undefined };
  const link = allowSave ? savedPublicFasta(input) : undefined;

  return <form className="eg-reference-url" autoComplete="off"
    onSubmit={event => {
    event.preventDefault();
    if (!url.trim() || busy) return;
    onSubmit(input, !!link && remember);
  }}>
    <label>FASTA URL
      <input type="text" inputMode="url" spellCheck={false} value={url} required disabled={busy}
        onChange={event => { setRemember(false); setUrl(event.target.value); }} placeholder="https://…/genome.fa or s3://bucket/genome.fa.gz" />
    </label>
    <p>The server must allow <a href="https://epgg.github.io/use-the-browser/pick-genome#remote-fasta"
      target="_blank" rel="noopener noreferrer">byte ranges and CORS</a>. The Browser looks for .fai beside the FASTA and .gzi for BGZF.</p>
    <details>
      <summary>Custom index URLs</summary>
      <label>FASTA index URL (.fai)
        <input type="text" inputMode="url" spellCheck={false} value={fai} disabled={busy}
          onChange={event => { setRemember(false); setFai(event.target.value); }} placeholder="Optional" />
      </label>
      <label>BGZF index URL (.gzi)
        <input type="text" inputMode="url" spellCheck={false} value={gzi} disabled={busy}
          onChange={event => { setRemember(false); setGzi(event.target.value); }} placeholder="Only for BGZF" />
      </label>
    </details>
    {link ? <PublicFastaChoice reference={link} checked={remember} onChange={setRemember} disabled={busy}
      label="Remember this public FASTA"
      hint="Save or replace the link for this assembly and offer it in project ZIPs. Only choose this for files anyone can read." />
    : allowSave && url.trim() && <p>Only public HTTPS or S3 links without credentials or query strings can be saved.</p>}
    <div className="eg-reference-actions">
      <button type="button" className="eg-action eg-outline" disabled={saving} onClick={onCancel}>Cancel</button>
      <button type="submit" className="eg-action ab-primary" disabled={!url.trim() || busy}>
        {busy ? "Checking…" : action}
      </button>
    </div>
  </form>;
}
