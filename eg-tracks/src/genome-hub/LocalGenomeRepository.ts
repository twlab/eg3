import isEqual from "lodash/isEqual";
import { IGenome, IGenomeHubSource } from "../types/genome-hub";
import { validBandRange } from "./chromosomeValidation";
import { parsePublicFasta, type PublicFasta } from "./publicFasta";

export interface GenomeEdits {
    name: string;
    defaultRegion: string;
    annotationTracks?: IGenome["annotationTracks"];
    defaultTracks?: IGenome["defaultTracks"];
}

export function validateGenomeEdits(genome: IGenome, changes: GenomeEdits) {
    const name = changes.name.trim();
    if (!name || name.length > 120 || /\p{Cc}/u.test(changes.name)) {
        throw new Error("Choose a display name of 1–120 characters without line breaks.");
    }
    const match = /^([^:]+):(\d+(?:,\d{3})*)-(\d+(?:,\d{3})*)$/.exec(changes.defaultRegion.trim());
    if (match) {
        const size = genome.chromosomes.find(chr => chr.name === match[1])?.length;
        const start = Number(match[2].replace(/,/g, ""));
        const end = Number(match[3].replace(/,/g, ""));
        if (size && validBandRange(start - 1, end, size)) {
            return { name, defaultRegion: match[1] + ":" + start + "-" + end };
        }
    }
    throw new Error("Choose an opening region within one sequence of this assembly, such as chr1:1-100.");
}

export default class LocalGenomeRepository implements IGenomeHubSource {
    private static readonly DB_NAME = "_eg-genome-hub";
    private static readonly STORE_NAME = "genomes";
    private static readonly DB_VERSION = 1;

    private dbPromise: Promise<IDBDatabase> | null = null;

    private getDB(): Promise<IDBDatabase> {
        if (!this.dbPromise) {
            this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open(LocalGenomeRepository.DB_NAME, LocalGenomeRepository.DB_VERSION);

                request.onupgradeneeded = (event) => {
                    const db = (event.target as IDBOpenDBRequest).result;
                    if (!db.objectStoreNames.contains(LocalGenomeRepository.STORE_NAME)) {
                        db.createObjectStore(LocalGenomeRepository.STORE_NAME, { keyPath: "id" });
                    }
                };

                request.onsuccess = () => {
                    request.result.onclose = () => {
                        this.dbPromise = null;
                    };

                    request.result.onversionchange = () => {
                        request.result.close();
                        this.dbPromise = null;
                    };

                    resolve(request.result);
                };

                request.onerror = () => reject(request.error);
            }).catch((error) => {
                // Allow a retry after storage permissions or available space change.
                this.dbPromise = null;
                throw error;
            });
        }

        return this.dbPromise;
    }

    async closeDB(): Promise<void> {
        if (this.dbPromise) {
            const db = await this.dbPromise;
            db.close();
            this.dbPromise = null;
        }
    }

    async listGenomes(): Promise<IGenome[]> {
        const db = await this.getDB();

        return new Promise<IGenome[]>((resolve, reject) => {
            const transaction = db.transaction(LocalGenomeRepository.STORE_NAME, "readonly");
            const store = transaction.objectStore(LocalGenomeRepository.STORE_NAME);
            const request = store.getAll();

            request.onsuccess = () => {
                resolve(request.result);
            };

            request.onerror = () => {
                reject(request.error);
            };
        });
    }

    async getGenomeById(id: uuid): Promise<IGenome> {
        const db = await this.getDB();

        return new Promise<IGenome>((resolve, reject) => {
            const transaction = db.transaction(LocalGenomeRepository.STORE_NAME, "readonly");
            const store = transaction.objectStore(LocalGenomeRepository.STORE_NAME);
            const request = store.get(id);

            request.onsuccess = () => {
                if (request.result) {
                    resolve(request.result);
                } else {
                    reject(new Error(`Genome with id ${id} not found`));
                }
            };

            request.onerror = () => reject(request.error);
        });
    }

    private async write<T>(operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
        const db = await this.getDB();
        return new Promise<T>((resolve, reject) => {
            const transaction = db.transaction(LocalGenomeRepository.STORE_NAME, "readwrite");
            // A request can succeed before the transaction aborts (e.g. quota).
            transaction.onabort = () => reject(transaction.error ?? new Error("Genome storage write aborted"));
            try {
                const request = operation(transaction.objectStore(LocalGenomeRepository.STORE_NAME));
                transaction.oncomplete = () => resolve(request.result);
            } catch (error) {
                transaction.abort();
                reject(error);
            }
        });
    }

    async createGenome(genome: IGenome): Promise<IGenome[]> {
        return this.write((store) => {
            // add rejects a duplicate even if another tab saved it first.
            // Read the updated list in the same transaction as the insert.
            store.add(genome);
            return store.getAll();
        });
    }

    private async edit(id: string, update: (stored: IGenome | undefined) => IGenome): Promise<IGenome[]> {
        const db = await this.getDB();
        return new Promise((resolve, reject) => {
            // A different tab could have edited the saved assembly since this
            // session opened. Check and modify the stored record atomically.
            const tx = db.transaction(LocalGenomeRepository.STORE_NAME, "readwrite");
            tx.onabort = () => reject(tx.error ?? new Error("Genome storage write aborted"));
            const store = tx.objectStore(LocalGenomeRepository.STORE_NAME);
            const read = store.get(id);
            read.onsuccess = () => {
                try {
                    store.put(update(read.result));
                    const all = store.getAll();
                    tx.oncomplete = () => resolve(all.result);
                } catch (error) {
                    tx.abort();
                    reject(error);
                }
            };
        });
    }

    async updatePublicFasta(genome: IGenome, reference?: PublicFasta): Promise<IGenome[]> {
        const next = reference === undefined ? undefined : parsePublicFasta(reference);
        return this.edit(genome.id, stored => {
            if (!stored || !isEqual(stored.chromosomes, genome.chromosomes) ||
                !isEqual(stored.publicFasta, genome.publicFasta)) {
                throw new Error("This local assembly or its saved reference changed. Reopen the assembly and try again.");
            }
            if (next) stored.publicFasta = next;
            else delete stored.publicFasta;
            return stored;
        });
    }

    async updateGenome(genome: IGenome, changes: GenomeEdits): Promise<IGenome[]> {
        const { name, defaultRegion } = validateGenomeEdits(genome, changes);
        // Redux adds the local flag and supplies a fallback name for older imports.
        const snapshot = (g: IGenome) => ({ ...g, name: g.name || g.id, customGenome: true });
        return this.edit(genome.id, stored => {
            if (!stored || !isEqual(snapshot(stored), snapshot(genome))) {
                throw new Error("This local assembly changed or was removed. Reload the browser and try again.");
            }
            // The internal name binds existing sessions, local files and gene tracks.
            if (name === (stored.name || stored.id)) delete stored.displayName;
            else stored.displayName = name;
            stored.defaultRegion = defaultRegion;
            if (changes.annotationTracks !== undefined) stored.annotationTracks = changes.annotationTracks;
            if (changes.defaultTracks !== undefined) stored.defaultTracks = changes.defaultTracks;
            return stored;
        });
    }

    async putGenome(genome: IGenome): Promise<uuid> {
        await this.write((store) => store.put(genome));
        return genome.id;
    }

    async deleteAllGenomes(): Promise<void> {
        await this.write((store) => store.clear());
    }

    async deleteGenome(id: uuid): Promise<void> {
        await this.write((store) => store.delete(id));
    }
}

type uuid = string;
