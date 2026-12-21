import type { PublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { resolveFastaUrls } from "@/lib/remoteFasta";
import "./publicFastaChoice.css";

// Use plain text, including in ZIP and JSON previews. A preview must not probe any host.
export function PublicFastaDetails({ reference }: { reference: PublicFasta }) {
  const files = resolveFastaUrls(reference.url, reference.fai, reference.gzi);
  const hosts = [...new Set(Object.values(files).map(url => new URL(url).host))];
  return <details className="eg-public-fasta-details">
    <summary>{hosts.join(", ")}</summary>
    <dl>
      <dt>FASTA</dt><dd>{reference.url}</dd>
      <dt>.fai</dt><dd>{reference.fai ?? files.fai}</dd>
      {files.gzi && <><dt>.gzi</dt><dd>{reference.gzi ?? files.gzi}</dd></>}
    </dl>
  </details>;
}

type ChoiceProps = {
  reference: PublicFasta;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
};

export function PublicFastaChoice({ reference, checked, onChange, label, hint, disabled }: ChoiceProps) {
  return <div className="eg-public-fasta-choice">
    <label>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
    <p>{hint}</p>
    <PublicFastaDetails reference={reference} />
  </div>;
}
