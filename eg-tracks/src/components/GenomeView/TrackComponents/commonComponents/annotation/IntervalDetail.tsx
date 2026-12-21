import type { IChromosomeInterval } from "../../../../../models/ChromosomeInterval";
import {
  getFeatureLocus,
  getFeatureName,
  getFeatureStrand,
} from "../../../../../models/Feature";
import { getRepeatClassDetails, getRepeatValue } from "../../../../../models/RepeatMaskerFeature";
import { Copy, FeatureCard, FeatureLocation } from "./FeatureCard";

// The renderer may pass a model or a plain tabix/BBI record.
export type IntervalFeature = (IChromosomeInterval | { locus: IChromosomeInterval }) & {
  id?: string;
  name?: string;
  strand?: string;
  label?: string;
  orientation?: string;
  repClass?: string;
  milliDiv?: string;
  rest?: string;
  3?: string;
  5?: string;
};

interface Props {
  feature: IntervalFeature;
  type: string;
  track?: string;
  dark?: boolean;
  onClose: () => void;
}

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

function RepeatFields({ feature, type }: Pick<Props, "feature" | "type">) {
  const description = getRepeatClassDetails(feature, type);
  const value = getRepeatValue(feature, type);
  return (
    <>
      {description && description !== "???" && (
        <div className="eg-gene-row"><span>Class</span>{description}</div>
      )}
      {Number.isFinite(value) && (
        <div className="eg-gene-row">
          <span>Divergence</span>
          <strong>{percent.format(1 - value)}</strong>
          <span>· 1 − divergence = {value.toFixed(2)}</span>
        </div>
      )}
    </>
  );
}

export default function IntervalDetail({ feature, type, track, dark, onClose }: Props) {
  const repeat = type === "repeatmasker" || type === "rmskv2";
  const { chr, start, end } = getFeatureLocus(feature);
  const rawName = getFeatureName(feature, type);
  const name = rawName === "." ? "" : rawName;
  const id = !repeat && feature.id ? String(feature.id) : "";
  const ensembl = id.startsWith("ENS");
  const url = ensembl
    ? "https://www.ensembl.org/Multi/Search/Results?q=" + encodeURIComponent(id)
    : "https://www.ncbi.nlm.nih.gov/gene/?term=" + encodeURIComponent(id.split(".")[0]);

  return (
    <FeatureCard kind={repeat ? "repeat" : "feature"} title={name || (repeat ? "Repeat" : "BED feature")}
      copyName={name} track={track} dark={dark} onClose={onClose}>
      {repeat && <RepeatFields feature={feature} type={type} />}
      {id && <div className="eg-gene-row">
        <span>ID</span>
        <code>{id}</code>
        <Copy value={id} field="feature ID" />
        <a href={url} target="_blank" rel="noopener noreferrer">{ensembl ? "Ensembl" : "NCBI"} ↗</a>
      </div>}
      <FeatureLocation chr={chr} start={start} end={end}
        strand={type === "bedcolor" ? undefined : getFeatureStrand(feature, type)} />
    </FeatureCard>
  );
}
