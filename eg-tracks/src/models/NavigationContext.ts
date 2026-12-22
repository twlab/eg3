import groupBy from "lodash/groupBy";
import sortedLastIndex from "lodash/sortedLastIndex";
import OpenInterval from "./OpenInterval";
import { FeatureSegment } from "./FeatureSegment";
import ChromosomeInterval from "./ChromosomeInterval";
import { Feature } from "./Feature";

const GAP_CHR = ""; // The special chromosome that gaps lie in.

// Feature lists are immutable within a context. Keep optional indexes out of
// serialized views and worker messages, and skip them for short lists.
const INDEX_THRESHOLD = 64;
const namesByList = new WeakMap<Feature[], Map<string, Feature>>();
const intervalsByList = new WeakMap<Feature[], {
  byStart: Feature[];
  maxEnds: number[];
}>();

function findByName(features: Feature[], name: string): Feature | undefined {
  if (features.length < INDEX_THRESHOLD) return features.find(f => f.getName() === name);
  let names = namesByList.get(features);
  if (!names) {
    names = new Map();
    for (const feature of features) {
      const label = feature.getName();
      // Preserve the first match for duplicated labels, including gaps.
      if (!names.has(label)) names.set(label, feature);
    }
    namesByList.set(features, names);
  }
  return names.get(name);
}

function genomicIndex(features: Feature[]) {
  if (features.length < INDEX_THRESHOLD) return undefined;
  let index = intervalsByList.get(features);
  if (!index) {
    // Genomic order is independent of display order. Track the furthest end
    // so a long interval enclosing later, shorter ones is never skipped.
    const byStart = features.slice().sort((a, b) => a.locus.start - b.locus.start);
    let end = -Infinity;
    const maxEnds = byStart.map(feature => {
      end = Math.max(end, feature.locus.end);
      return end;
    });
    index = { byStart, maxEnds };
    intervalsByList.set(features, index);
  }
  return index;
}

// Both formats capture a name, a position, an optional second name and a
// position. A hyphen separates coordinates only after a complete position.
const POSITION = String.raw`((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?(?:[eE][+-]?\d+)?)`;
const REGION = new RegExp(
  String.raw`^(.+):\s*${POSITION}\s*-\s*(?:(.+):\s*)?${POSITION}$`,
);
const SPACED_REGION = new RegExp(
  String.raw`^(\S+)\s+${POSITION}\s+(?:(\S+)\s+)?${POSITION}$`,
);

/**
 * A implicit coordinate system for the entire genome or a gene set view.  It represents everywhere that a user could
 * potentially navigate and view.
 *
 * A context constructs this coordinate system through an ordered list of features.  Features in NavigationContexts must
 * have non-empty, unique names.  In addition to this implicit coordinate system, NavContext methods also support
 * feature coordinates, which are a feature and base number relative to the start of the feature.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
class NavigationContext {
  public _name: string;
  public _features: Feature[];
  public _sortedFeatureStarts: number[];
  public _minCoordinateForFeature: Map<Feature, number>;
  public _featuresForChr: { [chr: string]: Feature[] };
  public _totalBases: number;
  public _isRegionSet: boolean;

  /**
   * Makes a special "feature" representing a gap in the genome.  To use, insert such objects into the feature list
   * during NavigationContext construction.
   *
   * @param {number} length - length of the gap in bases
   * @param {string} [name] - custom name of the gap feature
   * @return {Feature} a special "feature" representing a gap in the genome.
   */
  static makeGap(length: number, name = "Gap"): Feature {
    return new Feature(
      name,
      new ChromosomeInterval(GAP_CHR, 0, Math.round(length)),
    );
  }

  /**
   * @param {Feature} feature - feature to inspect
   * @return {boolean} whether the feature represents a gap in the genome
   */
  static isGapFeature(feature: Feature) {
    return feature.getLocus().chr === GAP_CHR;
  }

  /**
   * Makes a new instance.  Features must have non-empty, unique names.  The `isGenome` parameter does not change any
   * of the instance's functionality, but if it is true, it optimizes mapping functions.
   *
   * @param {string} name - name of this context
   * @param {Feature[]} features - list of features
   * @param {boolean} isGenome - whether the context covers the entire genome
   * @throws {Error} if the feature list has a problem
   */
  constructor(name: string, features: Array<any>) {
    this._name = name;
    this._features = features;
    this._minCoordinateForFeature = new Map();
    this._sortedFeatureStarts = [];
    this._featuresForChr = groupBy(
      features,
      (feature) => feature.getLocus().chr,
    );
    this._totalBases = 0;
    this._isRegionSet = false;
    for (const feature of features) {
      if (this._minCoordinateForFeature.has(feature)) {
        throw new Error(
          `Duplicate feature "${feature.getName()}" detected.  Features must be unique.`,
        );
      }
      this._minCoordinateForFeature.set(feature, this._totalBases);
      this._sortedFeatureStarts.push(this._totalBases);
      this._totalBases += feature.getLength();
    }
  }

  /**
   * If the input segment is in a reverse strand feature, returns a new segment that is the same size, but moved to
   * the other end of the feature.  In effect, it rotates a feature segment 180 degrees about the feature's center.
   *
   * Otherwise, returns the input unmodified.
   *
   * @example
   * let feature: Feature; // Pretend it has a length of 10
   * const segment = new FeatureSegment(feature, 2, 4);
   * this._flipIfReverseStrand(segment); // Returns new segment [6, 8)
   *
   * @param {FeatureSegment} segment - the feature segment to flip if on the reverse strand
   * @return {FeatureSegment} flipped feature segment, but only if the input was on the reverse strand
   */
  _flipIfReverseStrand(segment: FeatureSegment) {
    if (segment.feature.getIsReverseStrand()) {
      return new FeatureSegment(
        segment.feature,
        flip(segment.relativeEnd),
        flip(segment.relativeStart),
      );
    } else {
      return segment;
    }

    function flip(relativeBase: number) {
      return segment.feature.getLength() - relativeBase;
    }
  }

  /**
   * @return {string} this navigation context's name, as specified in the constructor
   */
  getName() {
    return this._name;
  }

  /**
   * Gets the internal feature list.  This list should be treated as read-only; modifying its elements causes
   * undefined behavior.
   *
   * @return {Feature[]} the internal feature list for this context
   */
  getFeatures() {
    return this._features.slice();
  }

  /**
   * @return {number} the total number of bases in this context, i.e. how many bases are navigable
   */
  getTotalBases() {
    return this._totalBases;
  }

  /**
   * Given a context coordinate, gets whether the base is navigable.
   *
   * @param {number} base - context coordinate
   * @return {boolean} whether the base is navigable
   */
  getIsValidBase(base: number): boolean {
    return 0 <= base && base < this._totalBases + 1;
  }

  /**
   * Gets the lowest context coordinate that the input feature has.  Throws an error if the feature cannot be found.
   *
   * Note that if the feature is on the forward strand, the result will represent the feature's start.  Otherwise, it
   * represents the feature's end.
   *
   * @param {Feature} feature - the feature to find
   * @return {number} the lowest context coordinate of the feature
   * @throws {RangeError} if the feature is not in this context
   */
  getFeatureStart(feature: Feature): number {
    const coordinate = this._minCoordinateForFeature.get(feature);
    if (coordinate === undefined) {
      throw new RangeError(
        `Feature "${feature.getName()}" not in this navigation context`,
      );
    } else {
      return coordinate;
    }
  }

  /**
   * Given a context coordinate, gets the feature in which it is located.  Returns a FeatureSegment that has 1 length,
   * representing a single base number relative to the feature's start.
   *
   * @param {number} base - the context coordinate to look up
   * @return {FeatureSegment} corresponding feature coordinate
   * @throws {RangeError} if the base is not in this context
   */
  convertBaseToFeatureCoordinate(base: number): FeatureSegment {
    if (!this.getIsValidBase(base)) {
      throw new RangeError(
        `Base number ${base} is invalid.  Valid bases in this context: [0, ${this.getTotalBases()})`,
      );
    }

    // Index of the feature that contains the context coordinate
    const index = sortedLastIndex(this._sortedFeatureStarts, base) - 1;
    const feature = this._features[index];
    const coordinate = base - this._sortedFeatureStarts[index];
    return this._flipIfReverseStrand(
      new FeatureSegment(feature, coordinate, coordinate + 1),
    );
  }

  /**
   * Given a segment of a feature from this navigation context, gets the context coordinates the segment occupies.
   *
   * @param {FeatureSegment} segment - feature segment from this context
   * @return {OpenInterval} context coordinates the feature segment occupies
   */
  convertFeatureSegmentToContextCoordinates(
    segment: FeatureSegment,
  ): OpenInterval {
    segment = this._flipIfReverseStrand(segment);
    const contextStart = this.getFeatureStart(segment.feature);
    return new OpenInterval(
      contextStart + segment.relativeStart,
      contextStart + segment.relativeEnd,
    );
  }

  /**
   * Converts genome coordinates to an interval of context coordinates.  Since coordinates can map
   * to multiple features, or none at all, this method returns a list of OpenInterval.
   *
   * @param interval - genome interval or a raw record with a chrom field
   * @return {OpenInterval[]} intervals of context coordinates
   */
  convertGenomeIntervalToBases(
    interval: ChromosomeInterval | { chrom: string; start: number; end: number },
  ): OpenInterval[] {
    // Normalize raw records before both the chromosome lookup and overlap test.
    const chrInterval = "chr" in interval
      ? interval
      : new ChromosomeInterval(interval.chrom, interval.start, interval.end);
    const features = this._featuresForChr[chrInterval.chr];
    if (!Array.isArray(features)) return [];
    const index = genomicIndex(features);
    const candidates = index?.byStart ?? features;
    const first = index ? sortedLastIndex(index.maxEnds, chrInterval.start) : 0;
    const contextIntervals: Array<OpenInterval> = [];

    for (let i = first; i < candidates.length; i++) {
      const feature = candidates[i];
      if (index && feature.locus.start >= chrInterval.end) break;
      if (feature.locus.end <= chrInterval.start) continue;
      const overlap = new FeatureSegment(feature).getGenomeOverlap(chrInterval);
      if (overlap) {
        contextIntervals.push(
          this.convertFeatureSegmentToContextCoordinates(overlap),
        );
      }
    }
    if (index && contextIntervals.length > 1) {
      contextIntervals.sort((a, b) => a.start - b.start);
    }
    return contextIntervals;
  }

  /**
   * Converts a context coordinate to one that ignores gaps in this instance.  Or, put another way, if we removed all
   * gaps in this instance, what would be the context coordinate of `base` be?
   *
   * @example
   * navContext = [10bp feature, 10bp gap, 10bp feature]
   * navContext.toGaplessCoordinate(5); // Returns 5
   * navContext.toGaplessCoordinate(15); // Returns 10
   * navContext.toGaplessCoordinate(25); // Returns 15
   *
   * @param {number} base - the context coordinate to convert
   * @return {number} context coordinate if gaps didn't exist
   */
  toGaplessCoordinate(base: number): number {
    // The exclusive right edge is a valid drag endpoint even though there
    // is no base there. Subtract just the gaps before or crossing the edge.
    if (!(base >= 0 && base <= this._totalBases)) throw new RangeError("Outside the navigation context");
    let gapBasesBefore = 0;
    for (const gap of this._featuresForChr[GAP_CHR] ?? []) {
      const start = this.getFeatureStart(gap);
      if (start >= base) break;
      gapBasesBefore += Math.min(base - start, gap.getLength());
    }
    return base - gapBasesBefore;
  }

  /**
   * Parses a location in this navigation context. Should be formatted like "$chrName:$startBase-$endBase" OR
   * "$featureName". Supports multi-chromosome intervals like "chr7:154900269-chr8:1379003".
   * Also supports whitespace-separated formats like "chr7 154900269 chr8 1379003".
   *
   * Returns an open interval of context coordinates. Throws RangeError on parse failure.
   *
   * @param {string} str - the string to parse
   * @return {OpenInterval} the context coordinates represented by the string
   * @throws {RangeError} when parsing an interval outside of the context or something otherwise nonsensical
   */
  parse(str: string, options?: { exactInterval?: boolean }): OpenInterval | undefined {
    const input = str.trim();
    const feature = options?.exactInterval ? undefined : findByName(this._features, input);
    if (feature) {
      const contextCoords = this.convertFeatureSegmentToContextCoordinates(
        new FeatureSegment(feature),
      );
      const center = 0.5 * (contextCoords.start + contextCoords.end);
      return new OpenInterval(center - 3, center + 3);
    }

    const match = input.match(REGION) ?? input.match(SPACED_REGION);
    if (!match) return undefined;

    const [, startChr, startText, endChr, endText] = match;
    const start = Number(startText.replace(/,/g, ""));
    const end = Number(endText.replace(/,/g, ""));
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new RangeError("Coordinates must be finite");
    }

    // Navigation can clip or round to the displayed feature. Sequence
    // exports must represent the entire one-based interval in their header.
    if (options?.exactInterval && (endChr || !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) || start < 1 || end < start)) return undefined;

    if (endChr) {
      // A saved multi-region view uses feature names. A BED label can also
      // be a chromosome name shared by several different regions in the set.
      const resolve = (name: string) => {
        const first = this._featuresForChr[name]?.[0];
        if (first?.getName() === name) return first;
        return findByName(this._features, name) ?? first;
      };
      const startFeature = resolve(startChr);
      const endFeature = resolve(endChr);

      if (!startFeature || !endFeature) {
        throw new RangeError(
          "One or more features unavailable in this context",
        );
      }

      let startContextCoord;
      let endContextCoord;
      if (startFeature.strand === "-") {
        startContextCoord =
          startFeature.locus.end - start + this.getFeatureStart(startFeature);
      } else {
        startContextCoord =
          start - startFeature.locus.start + this.getFeatureStart(startFeature);
      }
      if (endFeature.strand === "-") {
        endContextCoord =
          endFeature.locus.end - end + this.getFeatureStart(endFeature);
      } else {
        endContextCoord =
          end - endFeature.locus.start + this.getFeatureStart(endFeature);
      }

      return new OpenInterval(startContextCoord, endContextCoord);
    }

    const current = findByName(this._features, startChr);
    if (!current) throw new RangeError("Feature unavailable in this context");

    // Keep the exact sequence ID, including punctuation, when converting
    // one-based display coordinates to a half-open interval.
    const locus = new ChromosomeInterval(
      current.getLocus().chr,
      Math.max(0, Math.round(start) - 1),
      Math.round(end),
    );
    // Region sets can contain two named features at the same locus, even on
    // opposite strands. Resolve the named one, not the first genomic overlap.
    const overlap = new FeatureSegment(current).getGenomeOverlap(locus);
    if (options?.exactInterval && overlap?.getLocus().getLength() !== end - start + 1) return undefined;
    return overlap ? this.convertFeatureSegmentToContextCoordinates(overlap) : undefined;
  }
  // below is the version from Vincent
  // parse(str: string): OpenInterval {
  //   const feature = this._features.find((feature) => feature.getName() === str);
  //   if (feature) {
  //     const contextCoords = this.convertFeatureSegmentToContextCoordinates(
  //       new FeatureSegment(feature)
  //     );
  //     const center = 0.5 * (contextCoords.start + contextCoords.end);
  //     // This is safe because of setRegion in DisplayedRegionModel
  //     return new OpenInterval(center - 3, center + 3);
  //   }

  //   let start, end;
  //   if (str.split(`:`).length === 3) {
  //     /**
  //      * Support for multi-chr viewRegion str inputs, assuming form: "chra:b-chrc:d"
  //      */
  //     const segments = str.split("-");
  //     const start1 = Number(segments[0].split(`:`)[1]);
  //     const end1 = Number(segments[1].split(`:`)[1]);
  //     const endChr = Number(segments[1].split(`:`)[0].split(`r`)[1]);
  //     const miniIntStart = `${segments[0]}-${start1 + 4}`;
  //     const miniIntEnd = `chr${endChr}:${end1 - 4}-${end1}`;
  //     const startInt = ChromosomeInterval.parse(miniIntStart);
  //     const endInt = ChromosomeInterval.parse(miniIntEnd);
  //     const contextCoordsStart = this.convertGenomeIntervalToBases(startInt)[0];
  //     const contextCoordsEnd = this.convertGenomeIntervalToBases(endInt)[0];
  //     start = contextCoordsStart.start;
  //     end = contextCoordsEnd.end;
  //   } else if (str.split(`:`).length === 2) {
  //     const locus = ChromosomeInterval.parse(str);
  //     const contextCoords = this.convertGenomeIntervalToBases(locus)[0];
  //     start = contextCoords.start;
  //     end = contextCoords.end;
  //   } else {
  //     throw new RangeError("Interval of incorrect formatting");
  //   }

  //   // creates open interval based on the start of the first chr segment and the end of the last chr segment
  //   // can assume no gaps
  //   const contextCoords = new OpenInterval(start, end);
  //   if (!contextCoords) {
  //     throw new RangeError("Location unavailable in this context");
  //   } else {
  //     return contextCoords;
  //   }
  // }

  /**
   * Queries features that overlap an open interval of context coordinates.  Returns a list of FeatureSegment.
   *
   * @param {number} queryStart - (inclusive) start of interval, as a context coordinate
   * @param {number} queryEnd - (exclusive) end of interval, as a context coordinate
   * @param {boolean} [includeGaps] - whether to include gaps in the results.  Default: true
   * @return {FeatureSegment[]} list of feature intervals
   */
  getFeaturesInInterval(
    queryStart: number,
    queryEnd: number,
    includeGaps = true,
  ): FeatureSegment[] {
    const queryInterval = new OpenInterval(queryStart, queryEnd);
    const results: FeatureSegment[] = [];
    // Jump straight to the window containing the left edge. The cumulative
    // starts are in display order even for repeated and reversed regions.
    const starts = this._sortedFeatureStarts;
    const first = Math.max(0, sortedLastIndex(starts, queryInterval.start) - 1);
    for (let i = first; i < starts.length && starts[i] < queryInterval.end; i++) {
      const feature = this._features[i];
      if (!includeGaps && NavigationContext.isGapFeature(feature)) {
        continue;
      }
      const start = starts[i];
      const end = starts[i + 1] ?? this._totalBases;
      const relativeStart = Math.max(start, queryInterval.start) - start;
      const relativeEnd = Math.min(end, queryInterval.end) - start;
      if (relativeStart < relativeEnd) {
        const segment = new FeatureSegment(feature, relativeStart, relativeEnd);
        results.push(this._flipIfReverseStrand(segment));
      }
    }

    return results;
  }

  /**
   * Queries genomic locations that overlap an open interval of context coordinates.  The results are guaranteed to
   * not overlap each other.
   *
   * @param {number} queryStart - (inclusive) start of interval, as a context coordinate
   * @param {number} queryEnd - (exclusive) end of interval, as a context coordinate
   * @return {ChromosomeInterval[]} list of genomic locations
   */
  getLociInInterval(queryStart: number, queryEnd: number) {
    const featureSegments = this.getFeaturesInInterval(
      queryStart,
      queryEnd,
      false,
    );
    const loci = featureSegments.map((interval) => interval.getLocus());
    return ChromosomeInterval.mergeOverlaps(loci);
  }

  /**
   * check if a feature is in current context
   */
  hasFeatureWithName(queryFeature: Feature) {
    return this._features.some((feature) => feature.name === queryFeature.name);
  }
}

export default NavigationContext;
