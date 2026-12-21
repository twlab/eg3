import OutsideClickDetector from "./commonComponents/OutsideClickDetector";
import ReactDOM from "react-dom";
import { Manager, Reference, Popper } from "react-popper";
import FeatureDetail from "./commonComponents/annotation/FeatureDetail";
import HammockDetail from "./commonComponents/annotation/HammockDetail";
import JasparDetail, { type Motif } from "./commonComponents/annotation/JasparDetail";
import type { BamRecord } from "../../../models/BamRecord";
import type { Fiber } from "../../../models/Feature";
import type Snp from "../../../models/Snp";
import type Gene from "../../../models/Gene";
import type { ReactNode } from "react";
import type { FourDnFeature } from "../../../models/FourDnFeature";
import type { SegmentFeature } from "../../../models/SegmentFeature";
import { FourDnDetail } from "./imageTrackComponents/FourDnDetail";
import { imageCount } from "./bedComponents/IndexedAnnotation";
import type { rgbPeak } from "../../../models/RgbPeak";
import { FeatureCard, FeatureLocation } from "./commonComponents/annotation/FeatureCard";
import GeneDetail from "./geneAnnotationTrackComponents/GeneDetail";
import SnpDetail from "./SnpComponents/SnpDetail";
import VcfDetail, { type VcfFeature } from "./VcfComponents/VcfDetail";
import IntervalDetail, { type IntervalFeature } from "./commonComponents/annotation/IntervalDetail";

interface DetailProps {
  pageX: number;
  pageY: number;
  onClose: () => void;
  trackModel?: { label?: string; name?: string };
  dark?: boolean;
}

function detailPopover(
  container: HTMLElement | undefined,
  { pageX, pageY, onClose, dark }: DetailProps,
  render: (update?: () => void) => ReactNode,
  mode: "click" | "hover" = "click",
) {
  // Anchor and card share a coordinate system in standalone and embedded views.
  return ReactDOM.createPortal(
    <Manager>
      <Reference>
        {({ ref }) => <div ref={ref} style={{ position: "absolute", left: pageX, top: pageY, width: 0, height: 0 }} />}
      </Reference>
      <Popper placement="bottom-start" modifiers={[
        { name: "offset", options: { offset: [-20, 10] } },
        { name: "flip", options: { padding: 8 } },
        { name: "preventOverflow", options: { altAxis: true, padding: 8, tether: false } },
      ]}>
        {({ ref, style, update }) => mode === "hover" ? (
          <div ref={ref} style={{ ...style, zIndex: 1001, pointerEvents: "none" }}>
            <div className="eg-track-hover" data-dark={dark || undefined} role="tooltip" style={{ position: "static" }}>
              {render()}
            </div>
          </div>
        ) : (
          <div ref={ref} style={{ ...style, zIndex: 1001, pointerEvents: "auto" }}
            onPointerDown={event => event.stopPropagation()}
            onMouseDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            <OutsideClickDetector onOutsideClick={onClose}>
              {render(update)}
            </OutsideClickDetector>
          </div>
        )}
      </Popper>
    </Manager>,
    container ?? document.body,
  );
}

function cardProps({ trackModel, onClose, dark }: DetailProps) {
  return { track: trackModel?.label || trackModel?.name, onClose, dark };
}

interface ReadProps extends DetailProps {
  feature: Fiber;
  bs?: number;
}

// Modbed markers are hovered, so they must never take focus from the track.
function readHover(container: HTMLElement | undefined, props: ReadProps, value?: string) {
  return detailPopover(container, props, () => (
    <div className="eg-signal">
      <div className="eg-signal-title">{cardProps(props).track || "Read"}</div>
      <div className="eg-signal-row">{props.feature.getName()}</div>
      {value && <div className="eg-signal-locus">{value}</div>}
    </div>
  ), "hover");
}

// Keep both the anchor and the popover inside an embedded viewer's root.
const tooltipRenderers = (container?: HTMLElement) => ({
  bed(props: DetailProps & { feature: IntervalFeature; trackModel: { type: string } }) {
    const { feature, trackModel, onClose, dark } = props;
    return detailPopover(container, props, () => (
      <IntervalDetail feature={feature} type={trackModel.type}
        track={trackModel.label || trackModel.name} dark={dark} onClose={onClose} />
    ));
  },

  pairwise(props: DetailProps & { feature: SegmentFeature }) {
    const { feature, trackModel, dark, onClose } = props;
    const { category, segmentValue: value, details, locus } = feature;
    return detailPopover(container, props, () => (
      <FeatureCard kind="segment" title={category}
        track={trackModel?.label || trackModel?.name} dark={dark} onClose={onClose}>
        {value && <div className="eg-gene-row"><span>Value</span><strong>{value}</strong></div>}
        <FeatureLocation chr={locus.chr} start={locus.start} end={locus.end} />
        {details.map((detail, i) => <p key={i}>{detail}</p>)}
      </FeatureCard>
    ));
  },

  omero4dn(props: DetailProps & { feature: FourDnFeature }) {
    const { feature, trackModel, dark, onClose } = props;
    const { images, locus } = feature;
    return detailPopover(container, props, () => (
      <FeatureCard kind="image" title={"4DN · " + imageCount(images.length)}
        track={trackModel?.label || trackModel?.name} dark={dark} onClose={onClose}>
        <FeatureLocation chr={locus.chr} start={locus.start} end={locus.end} />
        <FourDnDetail images={images} />
      </FeatureCard>
    ));
  },

  rgbpeak(props: DetailProps & { feature: ReturnType<typeof rgbPeak> & { chr: string } }) {
    const { feature, trackModel, dark, onClose } = props;
    const name = feature.name === "." ? "" : feature.name;
    return detailPopover(container, props, () => (
      <FeatureCard kind="peak" title={name || "Peak"} copyName={name}
        track={trackModel?.label || trackModel?.name} dark={dark} onClose={onClose}>
        <div className="eg-gene-row">
          <span>Score</span>
          <i aria-hidden="true" style={{ background: feature.color, width: 12, height: 12, borderRadius: 2 }} />
          <strong>{feature.score}</strong>
        </div>
        <FeatureLocation chr={feature.chr} start={feature.start} end={feature.end} strand={feature.strand} />
      </FeatureCard>
    ));
  },

  geneannotation(props: DetailProps & { gene: Gene; setShow3dGene?: (gene: Gene) => void }) {
    const { gene, trackModel, dark, onClose, setShow3dGene } = props;
    return detailPopover(container, props, update => (
      <GeneDetail gene={gene} track={trackModel?.label || trackModel?.name}
        dark={dark} onClose={onClose} onResize={update}
        onShow3d={setShow3dGene ? () => {
          setShow3dGene(gene);
          onClose();
        } : undefined} />
    ));
  },

  hammock(props: DetailProps & {
    feature: IntervalFeature;
    configOptions?: { scoreNames?: string[]; scoreIndex?: number };
  }) {
    const { feature, configOptions } = props;
    return detailPopover(container, props, () => (
      <FeatureDetail type="hammock" feature={feature} {...cardProps(props)}>
        <HammockDetail feature={feature} scoreNames={configOptions?.scoreNames} scoreIndex={configOptions?.scoreIndex} />
      </FeatureDetail>
    ));
  },

  bam(props: DetailProps & { feature: BamRecord }) {
    const { reference, lines, read } = props.feature.getAlignment();
    return detailPopover(container, props, () => (
      <FeatureDetail type="bam" feature={props.feature} {...cardProps(props)}>
        <pre className="eg-detail-scroll eg-read-alignment" role="region" aria-label="Read alignment" tabIndex={0}>
          {"Ref  " + reference + "\n     " + lines + "\nRead " + read}
        </pre>
      </FeatureDetail>
    ));
  },

  snp(props: DetailProps & { snp: Snp }) {
    const { snp } = props;
    return detailPopover(container, props, () => (
      <FeatureCard kind="variant" title={snp.id || "SNP"} copyName={snp.id} {...cardProps(props)}>
        <SnpDetail snp={snp} />
      </FeatureCard>
    ));
  },

  categorical(props: DetailProps & {
    feature: IntervalFeature;
    configOptions?: { category?: Record<string, { name?: string }> };
  }) {
    return detailPopover(container, props, () => (
      <FeatureDetail type="categorical" feature={props.feature}
        category={props.configOptions?.category} {...cardProps(props)} />
    ));
  },

  vcf(props: DetailProps & { vcf: VcfFeature }) {
    return detailPopover(container, props, () => <VcfDetail vcf={props.vcf} {...cardProps(props)} />);
  },

  jaspar(props: DetailProps & { feature: Motif }) {
    return detailPopover(container, props, () => (
      <FeatureDetail type="jaspar" feature={props.feature} {...cardProps(props)}>
        <JasparDetail feature={props.feature} />
      </FeatureDetail>
    ));
  },

  normModbed(props: ReadProps) {
    return readHover(container, props, props.bs == null ? undefined : "Position " + props.bs + " in read");
  },

  barModbed(props: ReadProps & { onCount: number; total: number; onPct: number }) {
    const { onCount, total, onPct } = props;
    return readHover(container, props, onCount + "/" + total + " (" + (onPct * 100).toFixed(2) + "%)");
  },
});

export function createClickTooltipMap(container?: HTMLElement): Record<string, any> {
  const map = tooltipRenderers(container);
  return {
    ...map, refbed: map.geneannotation, biggenepred: map.geneannotation,
    snv: map.pairwise, snv2: map.pairwise,
    // Legacy callers passed an SNP here. Current IDR thumbnails open the image viewer directly.
    omeroidr: map.snp,
    bedcolor: map.bed, bigbed: map.bed, bigbedcolor: map.bed,
    repeatmasker: map.bed, rmskv2: map.bed,
  };
}

export const geneClickToolTipMap = createClickTooltipMap();
