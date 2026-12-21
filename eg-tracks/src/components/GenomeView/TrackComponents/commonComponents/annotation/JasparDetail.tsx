import { getFeatureScore, getFeatureStrand } from "../../../../../models/Feature";
import type { IntervalFeature } from "./IntervalDetail";

export type Motif = IntervalFeature & { matrixId?: string };

export default function JasparDetail({ feature }: { feature: Motif }) {
  // A formatted feature has a matrixId. Raw bigBed keeps it in the first extra field.
  const matrixId = feature.matrixId ?? feature.rest?.split("\t", 1)[0];
  const id = encodeURIComponent(matrixId || "");
  const reverse = getFeatureStrand(feature, "jaspar") === "-";
  const url = "https://jaspar.genereg.net/matrix/" + id + "/" + (reverse ? "?revcomp=1" : "");
  const logo = "https://jaspar.genereg.net/static/logos/all/svg/" + id + (reverse ? ".rc" : "") + ".svg";
  const score = getFeatureScore(feature, "jaspar");

  return (
    <>
      <div className="eg-gene-row">
        <span>Score</span><strong>{Number.isFinite(score) ? score : "—"}</strong>
      </div>
      {matrixId && <>
        <div className="eg-gene-row">
          <span>Matrix</span><code>{matrixId}</code>
          <a href={url} target="_blank" rel="noopener noreferrer">JASPAR ↗</a>
        </div>
        <img alt={matrixId + " motif"} className="eg-detail-motif" src={logo} />
      </>}
    </>
  );
}
