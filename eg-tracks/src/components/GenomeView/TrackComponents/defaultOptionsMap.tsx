import { DEFAULT_OPTIONS as defaultBigBedTrack } from "./bedComponents/BedAnnotation";
import { DEFAULT_OPTIONS as defaultNumericalTrack } from "./commonComponents/numerical/NumericalTrack";
import { DEFAULT_OPTIONS as defaultAnnotationTrack } from "../../../trackConfigs/config-menu-models.tsx/AnnotationTrackConfig";
import { DEFAULT_OPTIONS as defaultOmeroTrack } from "./imageTrackComponents/OmeroTrackComponents";
import { DEFAULT_OPTIONS as defaultCategorical } from "../../../trackConfigs/config-menu-models.tsx/CategoricalTrackConfig";
import { DEFAULT_OPTIONS as defaultMethylc } from "./MethylcComponents/MethylCTrackComputation";
import { DEFAULT_OPTIONS as defaultDynseq } from "./DynseqComponents/DynseqTrackComponents";
import { DEFAULT_OPTIONS as defaultBoxplotTrack } from "./commonComponents/stats/BoxplotTrackComponents";
import { DEFAULT_OPTIONS as defaultQBedTrack } from "./QBedComponents/QBedTrackComponents";
import { DEFAULT_OPTIONS as defaultFiberTrack } from "./bedComponents/FiberTrackComponent";
import { DEFAULT_OPTIONS as defaultInteractTrack } from "./InteractionComponents/InteractionTrackComponent";
import { DEFAULT_OPTIONS as defaultGenomeAlignTrack } from "./GenomeAlignComponents/GenomeAlignComponents";
import { defaultDynamic, defaultDynamicInteraction } from "./dynamicDefaults";
import { DEFAULT_OPTIONS as defaultMatplot } from "./commonComponents/numerical/MatplotTrackComponent";
import { DEFAULT_OPTIONS as defaultGeneAnnotationTrack } from "./geneAnnotationTrackComponents/GeneAnnotation";
import { DEFAULT_OPTIONS as defaultHammockTrack } from "../../../trackConfigs/config-menu-models.tsx/HammockTrackConfig";

import { DEFAULT_OPTIONS as defaultBedcolorTrack } from "../../../trackConfigs/config-menu-models.tsx/BedcolorTrackConfig";

import BedAnnotation, {
  DEFAULT_OPTIONS as defaultBedTrack,
} from "./bedComponents/BedAnnotation";

import { RepeatMaskerFeature } from "../../../models/RepeatMaskerFeature";
import OpenInterval from "../../../models/OpenInterval";
import {
  AnnotationDisplayModes,
  GenomeAlignDisplayModes,
  NumericalDisplayModes,
  VcfColorScaleKeys,
  VcfDisplayModes,
} from "../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import Feature, { getFeatureName } from "../../../models/Feature";
import { DefaultAggregators } from "../../../models/FeatureAggregator";

import { Fiber, JasparFeature } from "../../../models/Feature";
import Vcf from "./VcfComponents/Vcf";

import { indexedOptions } from "../../../trackConfigs/config-menu-models.tsx/IndexedAnnotationTrackConfig";

const ROW_VERTICAL_PADDING = 5;

// bam options
const ROW_PADDING = 2;
const BAM_HEIGHT = 10;
const BAM_ROW_HEIGHT = BAM_HEIGHT + ROW_PADDING;

// snp options

const SNP_HEIGHT = 9;
const SNP_ROW_VERTICAL_PADDING = 2;
const SNP_ROW_HEIGHT = SNP_HEIGHT + SNP_ROW_VERTICAL_PADDING;

/**
 * Horizontal room to keep free around a box drawn by BedAnnotation. A name
 * that fits is written inside the box; one that does not is written beside the
 * box only when "always draw label" is on, so only then does it need room.
 * Without this, long names push items onto separate rows although nothing is
 * drawn next to them. `options` is absent for callers that predate it, which
 * keep the old, roomier layout.
 */
function boxLabelPadding(name: string, xSpan: OpenInterval, options?: any) {
  const width = xSpan.end - xSpan.start;
  const estimatedLabelWidth = name.length * 9;
  if (estimatedLabelWidth < 0.5 * width) {
    return 5;
  }
  if (options && !options.alwaysDrawLabel) {
    return 5;
  }
  return 9 + estimatedLabelWidth;
}

function geneTrackOptions() {
  return {
    defaultOptions: {
      ...defaultGeneAnnotationTrack,
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
    },
    getGenePadding: (gene: Feature) => gene.getName().length * 9,
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  };
}

export const trackOptionMap: { [key: string]: any } = {
  ruler: {
    defaultOptions: {
      backgroundColor: "var(--bg-color)",
      height: 40,
      forceSvg: false,
    },
  },
  bigbed: {
    defaultOptions: {
      ...defaultBigBedTrack,
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
    },
    getGenePadding: (feature: Feature, xSpan: OpenInterval, options?: any) =>
      boxLabelPadding(getFeatureName(feature, "bigbed"), xSpan, options),
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },

  bigbedcolor: {
    defaultOptions: {
      ...defaultBigBedTrack,
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
      maxRows: 1,
    },
    getGenePadding: (feature: Feature, xSpan: OpenInterval, options?: any) =>
      boxLabelPadding(getFeatureName(feature, "bigbedcolor"), xSpan, options),
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  pairwise: indexedOptions("pairwise"),
  snv: indexedOptions("snv"),
  snv2: indexedOptions("snv2"),
  omero4dn: indexedOptions("omero4dn"),
  rgbpeak: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      maxRows: 1,
      hiddenPixels: 0,
      yScale: "auto",
      yMax: 1000,
      yMin: 0,
      backgroundColor: "var(--bg-color)",
    },
    getGenePadding: 0,
  },
  geneannotation: geneTrackOptions(),
  genomealign: {
    defaultOptions: {
      ...defaultGenomeAlignTrack,
      displayMode: GenomeAlignDisplayModes.AUTO,
    },
  },
  refbed: geneTrackOptions(),
  biggenepred: geneTrackOptions(),
  bed: {
    defaultOptions: {
      ...defaultBedTrack,
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
    },
    getGenePadding: (feature: Feature, xSpan: OpenInterval, options?: any) =>
      boxLabelPadding(getFeatureName(feature), xSpan, options),
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  hammock: {
    defaultOptions: {
      ...defaultBedTrack,
      ...defaultNumericalTrack,
      ...defaultHammockTrack,
    },
    getGenePadding: (feature: Feature, xSpan: OpenInterval, options?: any) =>
      boxLabelPadding(getFeatureName(feature, "hammock"), xSpan, options),
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  bedcolor: {
    defaultOptions: {
      ...defaultBedTrack,
      ...defaultAnnotationTrack,
      ...defaultBedcolorTrack,
    },
    getGenePadding: 0, // plain colored boxes, no labels
    ROW_HEIGHT: defaultBedcolorTrack.rowHeight + 2,
  },
  repeatmasker: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      maxRows: 1,
      height: 40,
      categoryColors: RepeatMaskerFeature.DEFAULT_CLASS_COLORS,
      displayMode: AnnotationDisplayModes.FULL,
      hiddenPixels: 0.5,
      backgroundColor: "var(--bg-color)",
      alwaysDrawLabel: true,
    },
    getGenePadding: function getGenePadding(
      feature: Feature,
      xSpan: OpenInterval,
    ) {
      const width = xSpan.end - xSpan.start;
      const estimatedLabelWidth =
        getFeatureName(feature, "repeatmasker").length * 9;
      if (estimatedLabelWidth < 0.5 * width) {
        return 5;
      } else {
        return 9 + estimatedLabelWidth;
      }
    },
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },

  rmskv2: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      maxRows: 1,
      height: 40,
      categoryColors: RepeatMaskerFeature.DEFAULT_CLASS_COLORS,
      displayMode: AnnotationDisplayModes.FULL,
      hiddenPixels: 0.5,
      backgroundColor: "var(--bg-color)",
      alwaysDrawLabel: true,
    },
    getGenePadding: function getGenePadding(
      feature: Feature,
      xSpan: OpenInterval,
    ) {
      const width = xSpan.end - xSpan.start;
      const estimatedLabelWidth = getFeatureName(feature, "rmskv2").length * 9;
      if (estimatedLabelWidth < 0.5 * width) {
        return 5;
      } else {
        return 9 + estimatedLabelWidth;
      }
    },
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  vcf: {
    defaultOptions: {
      ...defaultNumericalTrack,

      highValueColor: "blue",
      lowValueColor: "red",
      maxRows: 10,
      rowHeight: 20,
      hiddenPixels: 0,
      colorScaleKey: VcfColorScaleKeys.AF,
      displayMode: VcfDisplayModes.AUTO,
      ensemblStyle: false,

      aggregateMethod: DefaultAggregators.types.COUNT,
    },
    getGenePadding: function paddingFunc(vcf: Vcf, xSpan: OpenInterval) {
      const width = xSpan.end - xSpan.start;
      const estimatedLabelWidth = getFeatureName(vcf, "vcf").length * 9;
      if (estimatedLabelWidth < 0.5 * width) {
        return 5;
      } else {
        return 9 + estimatedLabelWidth;
      }
    },
  },
  omeroidr: {
    defaultOptions: {
      ...defaultOmeroTrack,
      ...defaultNumericalTrack,
      aggregateMethod: "IMAGECOUNT",
    },
    getGenePadding: function getGenePadding(gene) {
      return gene.getName().length * 9;
    },
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  bam: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
      mismatchColor: "yellow",
      deletionColor: "black",
      insertionColor: "green",
      color: "red",
      color2: "blue",
      smooth: 0, // for density mode

      aggregateMethod: "COUNT",
    },
    getGenePadding: 5,
    ROW_HEIGHT: BAM_ROW_HEIGHT,
  },
  snp: {
    defaultOptions: {
      ...defaultBedTrack,
      ...defaultNumericalTrack,
      ...defaultAnnotationTrack,
    },
    getGenePadding: 5,
    ROW_HEIGHT: SNP_ROW_HEIGHT,
  },
  modbed: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      ...defaultNumericalTrack,
      ...defaultFiberTrack,
      displayMode: "auto",
      aggregateMethod: DefaultAggregators.types.COUNT,
    },
    getGenePadding: function getGenePadding(
      feature: Fiber,
      xSpan: OpenInterval,
    ) {
      const width = xSpan.end - xSpan.start;
      const estimatedLabelWidth = feature.getName().length * 9;
      if (estimatedLabelWidth < 0.5 * width) {
        return 5;
      } else {
        return 9 + estimatedLabelWidth;
      }
    },
    ROW_HEIGHT: 40,
  },

  //SVG only tracks
  categorical: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      ...defaultCategorical,
      rowHeight: 20,
      color: "blue",
      maxRows: 1,
      hiddenPixels: 0.5,
      backgroundColor: "var(--bg-color)",
      alwaysDrawLabel: false,
      category: {},
    },
    getGenePadding: function getGenePadding(
      feature: Feature,
      xSpan: OpenInterval,
    ) {
      const width = xSpan.end - xSpan.start;
      const estimatedLabelWidth = getFeatureName(feature).length * 9;
      if (estimatedLabelWidth < 0.5 * width) {
        return 5;
      } else {
        return 9 + estimatedLabelWidth;
      }
    },
    ROW_HEIGHT: 9 + ROW_VERTICAL_PADDING,
  },
  jaspar: {
    defaultOptions: {
      ...defaultAnnotationTrack,

      hiddenPixels: 0.5,
      alwaysDrawLabel: true,
      backgroundColor: "var(--bg-color)",
    },
    getGenePadding: (feature: Feature, xSpan: OpenInterval, options?: any) =>
      boxLabelPadding(getFeatureName(feature, "jaspar"), xSpan, options),
    ROW_HEIGHT: BedAnnotation.HEIGHT + 2,
  },

  // canvas only tracks
  bigwig: {
    defaultOptions: {
      ...defaultNumericalTrack,
    },
  },
  methylc: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultMethylc,
    },
  },
  dynseq: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultDynseq,
    },
  },
  boxplot: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultBoxplotTrack,
    },
  },
  qbed: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultQBedTrack,
    },
  },
  bedgraph: {
    defaultOptions: {
      ...defaultNumericalTrack,
    },
  },
  // interaction track

  hic: {
    defaultOptions: {
      ...defaultInteractTrack,
    },
  },
  biginteract: {
    defaultOptions: {
      ...defaultInteractTrack,
    },
  },
  longrangecolor: {
    defaultOptions: {
      ...defaultInteractTrack,
    },
  },
  longrange: {
    defaultOptions: {
      ...defaultInteractTrack,
    },
  },

  // dynamic expandedloci tracks
  dynamichic: {
    defaultOptions: {
      ...defaultDynamicInteraction,
    },
  },
  dynamiclongrange: {
    defaultOptions: {
      ...defaultDynamicInteraction,
    },
  },
  dynamic: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultDynamic,
    },
  },
  // dynamic both nav
  matplot: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultMatplot,

      forceSvg: false,
    },
  },
  dbedgraph: {
    defaultOptions: {
      ...defaultNumericalTrack,
      color: "blue",
      color2: "red",
      rowHeight: 10,
      maxRows: 5,
      hiddenPixels: 0.5,
      speed: [5],
      playing: true,
      dynamicColors: [],
      useDynamicColors: false,
      backgroundColor: "var(--bg-color)",
      arrayAggregateMethod: "MEAN",
    },
  },
  dynamicbed: {
    defaultOptions: {
      ...defaultAnnotationTrack,
      color: "blue",
      color2: "red",
      rowHeight: 10,
      maxRows: 5,
      hiddenPixels: 0.5,
      speed: [5],
      playing: true,
      dynamicColors: [],
      useDynamicColors: false,
      backgroundColor: "var(--bg-color)",
    },
  },
  dynamicplot: {
    defaultOptions: {
      ...defaultNumericalTrack,
      ...defaultDynamic,
    },
  },
  error: {
    defaultOptions: {
      ...defaultNumericalTrack,
    },
  },
};
