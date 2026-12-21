import type { IChromosomeInterval } from "../../../../models/ChromosomeInterval";
import { getFeatureLocus } from "../../../../models/Feature";
import { FeatureCard, FeatureLocation } from "../commonComponents/annotation/FeatureCard";
import { getVariant, type Variant, type default as Vcf } from "./Vcf";

export type VcfFeature = Vcf | (Variant & IChromosomeInterval);
type Fields = Record<string, unknown>;
const SAMPLE_ROWS_THRESHOLD = 10;

function format(value: unknown) {
  if (value == null) return "—";
  return Array.isArray(value) ? value.join(",") : String(value);
}

function Samples({ samples }: { samples: Record<string, Fields> }) {
  const names = Object.keys(samples);
  if (!names.length) return null;
  const rows = names.slice(0, SAMPLE_ROWS_THRESHOLD);
  const columns = [...new Set(rows.flatMap(name => Object.keys(samples[name])))];
  return (
    <div className="eg-variant-samples">
      <strong>{names.length} {names.length === 1 ? "sample" : "samples"}</strong>
      {names.length > rows.length && <span> · Showing first {rows.length}</span>}
      <div className="eg-detail-scroll" tabIndex={0} role="region" aria-label="Sample genotypes">
        <table>
          <thead><tr>
            <th scope="col">Sample</th>
            {columns.map(col => <th scope="col" key={col}>{col}</th>)}
          </tr></thead>
          <tbody>
            {rows.map(name => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {columns.map(col => <td key={col}>{format(samples[name][col])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface Props {
  vcf: VcfFeature;
  track?: string;
  dark?: boolean;
  onClose: () => void;
}

export default function VcfDetail({ vcf, track, dark, onClose }: Props) {
  const variant = getVariant(vcf);
  const { chr, start, end } = getFeatureLocus(vcf);
  const ids: string[] = Array.isArray(variant.ID) ? variant.ID : variant.ID ? [variant.ID] : [];
  const name = ids.join(", ");
  const info = Object.entries(variant.INFO ?? {});
  // Keep the parser's lazy sample getter on the original variant until a click.
  const samples = variant.SAMPLES;

  return (
    <FeatureCard kind="variant" title={name || "VCF variant"} copyName={name}
      track={track} dark={dark} onClose={onClose}>
      <FeatureLocation chr={chr} start={start} end={end} />
      {!!ids.length && <div className="eg-gene-row eg-variant-links">
        <span>dbSNP</span>
        {ids.map(id => (
          <a key={id} href={"https://www.ncbi.nlm.nih.gov/snp/" + encodeURIComponent(id)}
            target="_blank" rel="noopener noreferrer">{id} ↗</a>
        ))}
      </div>}
      <dl className="eg-detail-fields">
        <div><dt>REF</dt><dd>{format(variant.REF)}</dd></div>
        <div><dt>ALT</dt><dd>{variant.ALT?.join(", ") || "—"}</dd></div>
        <div><dt>QUAL</dt><dd>{format(variant.QUAL)}</dd></div>
      </dl>
      {!!info.length && <dl className="eg-detail-fields" aria-label="Variant INFO">
        {info.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{format(value)}</dd></div>)}
      </dl>}
      {samples && <Samples samples={samples} />}
    </FeatureCard>
  );
}
