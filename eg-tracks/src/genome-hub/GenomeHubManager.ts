import type { IGenome } from "../types/genome-hub";
import LocalGenomeRepository, { type GenomeEdits } from "./LocalGenomeRepository";
import type { PublicFasta } from "./publicFasta";

export default class GenomeHubManager {
  private readonly localGenomeRepository: LocalGenomeRepository;

  private genomeCache: Map<string, IGenome> = new Map();

  private static instance: GenomeHubManager | null = null;

  private constructor() {
    this.localGenomeRepository = new LocalGenomeRepository();
  }

  static getInstance(): GenomeHubManager {
    if (!this.instance) {
      this.instance = new GenomeHubManager();
    }
    return this.instance;
  }

  async listCustomGenomes(): Promise<IGenome[]> {
    return this.localGenomeRepository.listGenomes();
  }

  async getGenomeById(id: string): Promise<IGenome> {
    if (this.genomeCache.has(id)) {
      return this.genomeCache.get(id)!;
    }

    const genome = await this.localGenomeRepository.getGenomeById(id);

    this.genomeCache.set(id, genome);

    return genome;
  }

  async preloadGenome(id: string): Promise<void> {
    const genome = await this.getGenomeById(id);
    this.genomeCache.set(id, genome);
  }

  isGenomeCached(id: string): boolean {
    return this.genomeCache.has(id);
  }

  getGenomeFromCache(id: string): IGenome | undefined {
    return this.genomeCache.get(id);
  }

  async createGenome(genome: IGenome): Promise<IGenome[]> {
    const genomes = await this.localGenomeRepository.createGenome(genome);
    this.genomeCache.set(genome.id, genome);
    return genomes;
  }

  async updatePublicFasta(genome: IGenome, reference?: PublicFasta): Promise<IGenome[]> {
    const genomes = await this.localGenomeRepository.updatePublicFasta(genome, reference);
    return this.cacheUpdate(genome.id, genomes);
  }

  async updateGenome(genome: IGenome, changes: GenomeEdits): Promise<IGenome[]> {
    const genomes = await this.localGenomeRepository.updateGenome(genome, changes);
    return this.cacheUpdate(genome.id, genomes);
  }

  private cacheUpdate(id: string, genomes: IGenome[]) {
    const updated = genomes.find(item => item.id === id);
    if (updated) this.genomeCache.set(id, updated);
    return genomes;
  }

  async putGenome(genome: IGenome): Promise<void> {
    await this.localGenomeRepository.putGenome(genome);
    this.genomeCache.set(genome.id, genome);
  }

  async genomeExists(id: string): Promise<boolean> {
    if (this.genomeCache.has(id)) return true;
    try {
      await this.localGenomeRepository.getGenomeById(id);
      return true;
    } catch {
      return false;
    }
  }

  async deleteAllGenomes(): Promise<void> {
    await this.localGenomeRepository.deleteAllGenomes();
    this.genomeCache.clear();
  }

  async deleteGenome(id: string): Promise<void> {
    await this.localGenomeRepository.deleteGenome(id as any);
    this.genomeCache.delete(id);
  }
}
