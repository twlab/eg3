import Feature, { FORWARD_STRAND_CHAR } from "./Feature";
import ChromosomeInterval from "./ChromosomeInterval";
import Genome from "./Genome";
import { validBandRange } from "../genome-hub/chromosomeValidation";

// Only the flanking bases may be clipped at a chromosome boundary.
export function validRegionLocus(locus: ChromosomeInterval, genome: Genome) {
  return Object.prototype.hasOwnProperty.call(genome._nameToChromosome, locus.chr) &&
    validBandRange(locus.start, locus.end, genome.getChromosome(locus.chr).getLength());
}

type FlankingStrategyType = 0 | 1 | 2;

/**
 * A FlankingStrategy without the methods.
 */
export interface IFlankingStrategy {
  type: FlankingStrategyType;
  upstream: number;
  downstream: number;
}

/**
 * An algorithm that modifies feature coordinates.
 *
 * @implements {Serializable}
 * @author Silas Hsu
 */
class FlankingStrategy {
  static SURROUND_ALL: FlankingStrategyType = 0;
  static SURROUND_START: FlankingStrategyType = 1;
  static SURROUND_END: FlankingStrategyType = 2;

  /**
   * Makes a new instance.  Does not do any sanity checks; nonsense parameters will cause `makeFlankedFeature` to
   * return null.
   *
   * @param {FlankingStrategyType} [type] - type of strategy; see static variables for a selection
   * @param {number} [upstream] - number of bases upstream to expand input features
   * @param {number} [downstream] - number of bases downstream to expand input features
   */
  constructor(
    public type: FlankingStrategyType = FlankingStrategy.SURROUND_ALL,
    public upstream: number = 0,
    public downstream: number = 0
  ) {}

  getValidationError(): string {
    if (![0, 1, 2].includes(this.type)) return "Choose a flanking strategy.";
    if (!Number.isSafeInteger(this.upstream) || !Number.isSafeInteger(this.downstream) ||
        this.upstream < 0 || this.downstream < 0) {
      return "Enter whole numbers of zero or more for upstream and downstream bases.";
    }
    if (this.type !== FlankingStrategy.SURROUND_ALL && !this.upstream && !this.downstream) {
      return "Add at least one upstream or downstream base around the region start or end.";
    }
    return "";
  }

  /**
   * @return {this}
   */
  serialize() {
    return this;
  }

  /**
   * @param {IFlankingStrategy} object
   * @return {IFlankingStrategy}
   */
  static deserialize(object: IFlankingStrategy) {
    // Older versions accepted numbers saved as strings. Keep fractional and
    // invalid values visible for correction rather than rounding them.
    const bases = (value: unknown = 0) => typeof value === "number" ? value
      : typeof value === "string" && value.trim() ? Number(value) : NaN;
    return new FlankingStrategy(
      object?.type,
      bases(object?.upstream),
      bases(object?.downstream)
    );
  }

  /**
   * Shallowly clones this, sets a prop to a value, and returns the result.
   *
   * @param {string} prop - the prop to set
   * @param {any} value - the value to set
   * @return {FlankingStrategy} cloned and modified version of this
   */
  cloneAndSetProp(prop: string, value: any): FlankingStrategy {
    const newStrategy = new FlankingStrategy(
      this.type,
      this.upstream,
      this.downstream
    );
    newStrategy[prop] = value;
    return newStrategy;
  }

  /**
   * Makes a new Feature with a locus that flanks some part of the input Feature, depending on strategy type.  The
   * genome parameter ensures that the modified locus stays within the genome.  If the input Feature is not in the
   * genome at all, returns null.
   *
   * @param {Feature} feature - feature whose coordinates to use
   * @param {Genome} genome - the genome in which this feature is located
   * @return {Feature} new Feature whose locus is based off the input Feature
   */
  makeFlankedFeature(feature: Feature, genome: Genome) {
    if (this.getValidationError() || !validRegionLocus(feature.getLocus(), genome)) return null;
    // Older manually added regions have no strand and display forward.
    const reverse = feature.getIsReverseStrand();
    const unsafeInterval = this._makeFlankedCoordinates(feature.getLocus(), !reverse);
    const safeInterval = genome.intersectInterval(unsafeInterval);
    if (!safeInterval) {
      return null;
    }
    return new Feature(feature.getName(), safeInterval,
      reverse ? feature.getStrand() : FORWARD_STRAND_CHAR);
  }

  /**
   * From the input genomic location, makes a new location flanking some part of it depending on this strategy type.
   * Does no checks to ensure the output is within the genome.
   *
   * @param {ChromosomeInterval} locus - location to flank
   * @param {boolean} isForwardStrand - strand of the input; affects what is upstream and downstream
   * @return {ChromosomeInterval} flanked location
   */
  _makeFlankedCoordinates(
    locus: ChromosomeInterval,
    isForwardStrand: boolean
  ): ChromosomeInterval {
    let transcriptionStart, transcriptionEnd, moveUpstream, moveDownstream;
    if (isForwardStrand) {
      transcriptionStart = locus.start;
      transcriptionEnd = locus.end;
      moveUpstream = (base: number) => base - this.upstream;
      moveDownstream = (base: number) => base + this.downstream;
    } else {
      transcriptionStart = locus.end;
      transcriptionEnd = locus.start;
      moveUpstream = (base: number) => base + this.upstream;
      moveDownstream = (base: number) => base - this.downstream;
    }

    let newInterval;
    switch (this.type) {
      case FlankingStrategy.SURROUND_ALL:
        newInterval = [transcriptionStart, transcriptionEnd];
        break;
      case FlankingStrategy.SURROUND_START:
        newInterval = [transcriptionStart, transcriptionStart];
        break;
      case FlankingStrategy.SURROUND_END:
        newInterval = [transcriptionEnd, transcriptionEnd];
        break;
      default:
        console.warn("Unknown strategy type; defaulting to SURROUND_ALL");
        newInterval = [transcriptionStart, transcriptionEnd];
    }

    newInterval[0] = moveUpstream(newInterval[0]);
    newInterval[1] = moveDownstream(newInterval[1]);
    if (newInterval[0] <= newInterval[1]) {
      return new ChromosomeInterval(locus.chr, newInterval[0], newInterval[1]);
    } else {
      return new ChromosomeInterval(locus.chr, newInterval[1], newInterval[0]);
    }
  }
}

export default FlankingStrategy;
