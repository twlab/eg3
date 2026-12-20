import OutsideClickDetector from "./commonComponents/OutsideClickDetector";
import ReactDOM from "react-dom";
import { Manager, Reference, Popper } from "react-popper";
import FeatureDetail from "./commonComponents/annotation/FeatureDetail";
import HammockDetail from "./commonComponents/annotation/HammockDetail";
import JasparDetail from "./commonComponents/annotation/JasparDetail";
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
import Vcf from "./VcfComponents/Vcf";
import VcfDetail from "./VcfComponents/VcfDetail";
import {
  getFeatureLength,
  getFeatureLocusString,
  getFeatureName,
  getFeatureStrand,
} from "../../../models/Feature";
import {
  getRepeatClassDetails,
  getRepeatValue,
} from "../../../models/RepeatMaskerFeature";
const BACKGROUND_COLOR = "rgba(173, 216, 230, 0.9)"; // lightblue with opacity adjustment

const ARROW_SIZE = 16;
interface DetailProps {
  pageX: number;
  pageY: number;
  onClose: () => void;
  trackModel?: { label?: string; name?: string };
  dark?: boolean;
}

function detailPopover(
  container: HTMLElement | undefined,
  { pageX, pageY, onClose }: DetailProps,
  render: (update?: () => void) => ReactNode,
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
        {({ ref, style, update }) => (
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

// Keep both the anchor and the popover inside an embedded viewer's root.
const tooltipRenderers = (container?: HTMLElement) => ({
  bigbed: function bedClickToolTip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    trackModel,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    trackModel?: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={undefined}
                        queryEndpoint={undefined}
                        type={trackModel?.type}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },
  bigbedcolor: function bedClickToolTip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    trackModel,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    trackModel?: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={undefined}
                        queryEndpoint={undefined}
                        type={trackModel?.type}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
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

  bed: function bedClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={undefined}
                        queryEndpoint={undefined}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  bedcolor: function bedcolorClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    trackModel,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    trackModel?: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={undefined}
                        queryEndpoint={undefined}
                        type={trackModel?.type}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  hammock: function hammockClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    configOptions,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    configOptions?: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <HammockDetail
                        feature={feature}
                        scoreNames={configOptions?.scoreNames}
                        scoreIndex={configOptions?.scoreIndex}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  repeatmasker: function repeatMaskLeftClick({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    trackModel,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    trackModel: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <div>
                        <div>
                          <span
                            className="Tooltip-major-text"
                            style={{ marginRight: 5 }}
                          >
                            {getFeatureName(feature, trackModel?.type)}
                          </span>
                          <span className="Tooltip-minor-text">
                            {getRepeatClassDetails(feature, trackModel?.type)}
                          </span>
                        </div>
                        <div>
                          {getFeatureLocusString(feature)} (
                          {getFeatureLength(feature)}bp)
                        </div>
                        <div>
                          (1 - divergence%) ={" "}
                          {getRepeatValue(feature, trackModel?.type).toFixed(2)}
                        </div>
                        <div>
                          strand: {getFeatureStrand(feature, trackModel?.type)}
                        </div>
                        <div className="Tooltip-minor-text">
                          {trackModel.getDisplayLabel()}
                        </div>
                      </div>
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  omeroidr: function omeroidrClickToolTip({
    snp,
    pageX,
    pageY,
    onClose,
  }: {
    snp: any;
    pageX: number;
    pageY: number;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <SnpDetail snp={snp} />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  bam: function bamClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });
    const alignment = feature.getAlignment();
    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={undefined}
                        queryEndpoint={undefined}
                      />
                      <div
                        style={{ fontFamily: "monospace", whiteSpace: "pre" }}
                      >
                        <div>Ref {alignment.reference}</div>
                        <div> {alignment.lines}</div>
                        <div>Read {alignment.read}</div>
                      </div>
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  snp: function SnpClickToolTip({
    snp,
    pageX,
    pageY,
    name = "",
    onClose,
  }: {
    snp: any;
    pageX: number;
    pageY: number;
    name?: string;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <SnpDetail snp={snp} />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  categorical: function featureClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
    configOptions,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
    configOptions: any;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <FeatureDetail
                        feature={feature}
                        category={configOptions.category}
                        queryEndpoint={undefined}
                      />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  vcf: function VcfClickToolTip({
    vcf,
    pageX,
    pageY,
    name,
    onClose,
  }: {
    vcf: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
  }) {
    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <VcfDetail vcf={vcf as Vcf} />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  jaspar: function JasparClickTooltip({
    feature,
    pageX,
    pageY,
    name,
    onClose,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    name: string;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div>
              {ReactDOM.createPortal(
                <>
                  <div
                    ref={ref}
                    style={{
                      ...style,
                      ...contentStyle,
                      zIndex: 1001,
                    }}
                    className="Tooltip"
                  >
                    <OutsideClickDetector onOutsideClick={onClose}>
                      <JasparDetail feature={feature} />
                    </OutsideClickDetector>
                  </div>
                  <div
                    ref={arrowProps.ref}
                    style={{
                      ...arrowProps.style,
                      width: 0,
                      height: 0,
                      position: "absolute",
                      left: pageX - 8,
                      top: pageY,
                      borderLeft: `${ARROW_SIZE / 2}px solid transparent`,
                      borderRight: `${ARROW_SIZE / 2}px solid transparent`,
                      borderBottom: `${ARROW_SIZE}px solid ${BACKGROUND_COLOR}`,
                    }}
                  />
                </>,
                container ?? document.body,
              )}
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  normModbed: function normToolTip({
    bs,
    pageX,
    pageY,
    feature,
    onClose,
  }: {
    bs: any;
    pageX: number;
    pageY: number;
    feature: any;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div
              ref={ref}
              style={{
                ...style,
                ...contentStyle,
                zIndex: 1001,
              }}
              className="Tooltip"
            >
              <OutsideClickDetector onOutsideClick={onClose}>
                <div>
                  {bs && `position ${bs} in`} {feature.getName()} read
                </div>
              </OutsideClickDetector>
              <div>{feature.getName()}</div>
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },

  barModbed: function barTooltip({
    feature,
    pageX,
    pageY,
    onCount,
    onPct,
    total,
    onClose,
  }: {
    feature: any;
    pageX: number;
    pageY: number;
    onCount: number;
    onPct: number;
    total: number;
    onClose: () => void;
  }) {
    const contentStyle = Object.assign({
      marginTop: ARROW_SIZE,
      pointerEvents: "auto",
    });

    return ReactDOM.createPortal(
      <Manager>
        <Reference>
          {({ ref }) => (
            <div
              ref={ref}
              style={{
                position: "absolute",
                left: pageX - 8 * 2,
                top: pageY,
              }}
            />
          )}
        </Reference>
        <Popper
          placement="bottom-start"
          modifiers={[{ name: "flip", enabled: false }]}
        >
          {({ ref, style, placement, arrowProps }) => (
            <div
              ref={ref}
              style={{
                ...style,
                ...contentStyle,
                zIndex: 1001,
              }}
              className="Tooltip"
            >
              <OutsideClickDetector onOutsideClick={onClose}>
                <div>
                  {onCount}/{total} ({`${(onPct * 100).toFixed(2)}%`})
                </div>
              </OutsideClickDetector>
              <div>{feature.getName()}</div>
            </div>
          )}
        </Popper>
      </Manager>,
      container ?? document.body,
    );
  },
});

export function createClickTooltipMap(container?: HTMLElement): Record<string, any> {
  const map = tooltipRenderers(container);
  return {
    ...map, refbed: map.geneannotation, biggenepred: map.geneannotation,
    snv: map.pairwise, snv2: map.pairwise,
  };
}

export const geneClickToolTipMap = createClickTooltipMap();
