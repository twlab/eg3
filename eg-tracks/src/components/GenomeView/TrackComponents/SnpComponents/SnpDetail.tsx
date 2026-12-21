import { getFeatureLocus, getFeatureStrand } from "../../../../models/Feature";
import type Snp from "../../../../models/Snp";
import { FeatureLocation } from "../commonComponents/annotation/FeatureCard";

export default function SnpDetail({ snp }: { snp: Snp }) {
  const { chr, start, end } = getFeatureLocus(snp);
  return (
    <>
      <FeatureLocation chr={chr} start={start} end={end} strand={getFeatureStrand(snp, "snp")} />
      <div className="eg-gene-row">
        <span>Variant ID</span><code>{snp.id}</code>
        <a href={"https://www.ncbi.nlm.nih.gov/snp/?term=" + encodeURIComponent(snp.id)}
          target="_blank" rel="noopener noreferrer">dbSNP ↗</a>
      </div>
      {!!snp.alleles?.length && <div className="eg-gene-row"><span>Alleles</span><code>{snp.alleles.join(" / ")}</code></div>}
      {snp.consequence_type && <div className="eg-gene-row"><span>Consequence</span>{snp.consequence_type}</div>}
    </>
  );
}
