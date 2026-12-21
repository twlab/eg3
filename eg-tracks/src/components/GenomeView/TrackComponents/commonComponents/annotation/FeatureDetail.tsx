import type { ReactNode } from "react";
import { getFeatureLocus, getFeatureName, getFeatureStrand } from "../../../../../models/Feature";
import { FeatureCard, FeatureIdentifier, FeatureLocation } from "./FeatureCard";
import type { IntervalFeature } from "./IntervalDetail";

const titles = {
  bam: "Read",
  categorical: "Category",
  hammock: "Hammock feature",
  jaspar: "JASPAR motif",
};

interface Props {
  feature: IntervalFeature;
  type: keyof typeof titles;
  category?: Record<string, { name?: string }>;
  track?: string;
  dark?: boolean;
  onClose: () => void;
  children?: ReactNode;
}

export default function FeatureDetail({ feature, type, category, track, dark, onClose, children }: Props) {
  const raw = getFeatureName(feature, type);
  const name = category?.[raw]?.name || raw;
  const { chr, start, end } = getFeatureLocus(feature);
  return (
    <FeatureCard kind="feature" title={name || titles[type]} copyName={name}
      track={track} dark={dark} onClose={onClose}>
      {feature.id && <FeatureIdentifier id={String(feature.id)} />}
      <FeatureLocation chr={chr} start={start} end={end} strand={getFeatureStrand(feature, type)} />
      {children}
    </FeatureCard>
  );
}
