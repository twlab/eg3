import clone from "lodash/clone";
import Feature, { IFeature, FORWARD_STRAND_CHAR } from "./Feature";
import NavigationContext from "./NavigationContext";
import FlankingStrategy, { IFlankingStrategy, validRegionLocus } from "./FlankingStrategy";
import { getGenomeConfig } from "./genomes/allGenomes";
import Genome from "./Genome";
import Chromosome from "./Chromosome";
import { validChromosomeName } from "../genome-hub/chromosomeValidation";

/**
 * A RegionSet without methods.
 */
export interface IRegionSet {
  name: string;
  features: IFeature[];
  genomeName: string;
  flankingStrategy: IFlankingStrategy;
  noFlip?: boolean;
  id?: any;
  genome?: any;
  customChromosomes?: { name: string; length: number }[];
}

/**
 * A set of features that undergoes some configuration before being exported to a navigation context.
 *
 * @implements {Serializable}
 * @author Silas Hsu
 */
class RegionSet {
  /**
   * Makes a new instance.  The flankingStrategy parameter is used to modify all features before constructing a
   * NavigationContext.
   *
   * @param {string} [name] - name of this region set
   * @param {Feature[]} [features] - list of features in this set
   * @param {Genome} genome - genome to which the features belong
   * @param {FlankingStrategy} flankingStrategy - feature modifier
   */
  constructor(
    public name = "",
    public features: Feature[] = [],
    public genome: Genome,
    public flankingStrategy: FlankingStrategy,
    public genomeName: string = "",
    public id: any = "",
    public customChromosomes?: IRegionSet["customChromosomes"],
    public noFlip = false,
  ) {
    this.name = name;
    this.features = features;
    this.genome = genome;
    this.flankingStrategy = flankingStrategy;
    this.genomeName = genomeName;
  }

  serialize(): IRegionSet {
    return {
      name: this.name,
      features: this.features.map((feature) => feature.serialize()),
      genomeName: this.genome._name,
      ...(this.id && { id: this.id }),
      ...(this.noFlip && { noFlip: true }),
      ...(this.customChromosomes && { customChromosomes: this.customChromosomes }),
      flankingStrategy: this.flankingStrategy.serialize(),
    };
  }

  static deserialize(object: IRegionSet): RegionSet {
    const genomeName = object.genomeName
      ? object.genomeName
      : object.genome._name;
    // Uploaded genomes are local and can even share a name with a site
    // assembly. Rebuild their coordinate map without registering it globally.
    const { customChromosomes } = object;
    let genome: Genome | undefined;
    if (customChromosomes) {
      const seen = new Set<string>();
      if (!Array.isArray(customChromosomes) || !customChromosomes.length) {
        throw new Error("Invalid custom region set chromosomes");
      }
      genome = new Genome(genomeName, customChromosomes.map(({ name, length }) => {
        if (!validChromosomeName(name) || seen.has(name) || !Number.isSafeInteger(length) || length < 1) {
          throw new Error("Invalid custom region set chromosome");
        }
        seen.add(name);
        return new Chromosome(name, length);
      }));
    } else {
      genome = getGenomeConfig(genomeName)?.genome;
    }
    if (!genome) {
      throw new Error(
        `Cannot deserialize RegionSet object due to unknown genome name ${genomeName}`,
      );
    }
    return new RegionSet(
      object.name,
      object.features.map(Feature.deserialize),
      genome,
      FlankingStrategy.deserialize(object.flankingStrategy),
      genomeName, object.id, customChromosomes, object.noFlip === true,
    );
  }

  /**
   * Shallowly clones this, sets a prop to a value, and returns the result.
   *
   * @param {string} propName - the prop to set
   * @param {any} value - the value to set
   * @return {RegionSet} cloned and modified version of this
   */
  cloneAndSet(propName: string, value: any): RegionSet {
    const newSet = clone(this);
    newSet[propName] = value;
    return newSet;
  }

  /**
   * Clones this, and then adds a new feature to this set.  Features must have a valid name, and be in the genome;
   * otherwise, an error will result.
   *
   * @param {Feature} feature - the feature to add
   * @return {RegionSet} cloned and modified version of this
   * @throws {RangeError} if the input feature is invalid in some way
   */
  cloneAndAddFeature(feature: Feature): RegionSet {
    return this.cloneAndAddFeatures([feature]);
  }

  private featureError(features: Feature[]): string {
    if (!features.length) return "Add at least one region.";
    const names = new Set<string>();
    for (const feature of features) {
      const name = feature.getName();
      if (typeof name !== "string" || !name.trim()) return "Enter a name for each region.";
      if (names.has(name)) return `“${name}” occurs more than once. Remove the duplicate.`;
      names.add(name);
      if (!validRegionLocus(feature.getLocus(), this.genome)) {
        return `Check the coordinates of “${name}”. Use at least one base within ${this.genome.getName()}.`;
      }
    }
    return "";
  }

  /** Check the entire batch before committing any rows, including duplicates within it. */
  cloneAndAddFeatures(features: Feature[]): RegionSet {
    const newFeatures = this.features.concat(features);
    const error = this.featureError(newFeatures);
    if (error) throw new RangeError(error);
    return this.cloneAndSet("features", newFeatures);
  }

  /**
   * Clones this, and then deletes a feature from this set.
   *
   * @param {number} index - index of the feature to delete
   * @return {RegionSet} cloned and modified version of this
   */
  cloneAndDeleteFeature(index: number): RegionSet {
    const newFeatures = this.features.slice();
    newFeatures.splice(index, 1);
    return this.cloneAndSet("features", newFeatures);
  }

  /** @deprecated Use cloneAndSet("noFlip", true) to change display orientation. */
  cloneAndAllPlusStrand(): RegionSet {
    return this.cloneAndSet("noFlip", true);
  }

  /** Compute biological flanks first. Only the new display features can change direction. */
  makeFlankedFeatures() {
    return this.features.map((feature) => {
      const displayed = this.flankingStrategy.makeFlankedFeature(feature, this.genome);
      if (displayed && this.noFlip) displayed.strand = FORWARD_STRAND_CHAR;
      return displayed;
    });
  }

  /** Invalid saved windows should remain editable, but never become a navigation context. */
  getValidationError(flankedFeatures = this.makeFlankedFeatures()): string {
    const error = this.featureError(this.features) || this.flankingStrategy.getValidationError();
    if (error) return error;
    const invalid = this.features.findIndex((_, i) => !flankedFeatures[i]);
    if (invalid !== -1) {
      return `The window for “${this.features[invalid].getName()}” falls outside the chromosome. Adjust the flanking bases.`;
    }
    return "";
  }

  /**
   * Equivalent to calling {@link makeFlankedFeatures()} and then making a navigation context out of them.
   *
   * @return {NavigationContext} - navigation context from flanked features
   */
  makeNavContext(): NavigationContext {
    const flankedFeatures = this.makeFlankedFeatures();
    const error = this.getValidationError(flankedFeatures);
    if (error) throw new RangeError(error);
    const context = new NavigationContext(this.name, flankedFeatures);
    context._isRegionSet = true;
    return context;
  }
}

export default RegionSet;
