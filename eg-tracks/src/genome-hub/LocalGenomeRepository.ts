import isEqual from "lodash/isEqual";
import { IGenome, IGenomeHubSource } from "../types/genome-hub";
import { parsePublicFasta, type PublicFasta } from "./publicFasta";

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

    async updatePublicFasta(genome: IGenome, reference?: PublicFasta): Promise<IGenome[]> {
        const next = reference === undefined ? undefined : parsePublicFasta(reference);
        const db = await this.getDB();
        return new Promise((resolve, reject) => {
            // A different tab could have edited the saved assembly since this
            // session opened. Check and modify the stored record atomically.
            const tx = db.transaction(LocalGenomeRepository.STORE_NAME, "readwrite");
            tx.onabort = () => reject(tx.error ?? new Error("Genome storage write aborted"));
            const store = tx.objectStore(LocalGenomeRepository.STORE_NAME);
            const read = store.get(genome.id);
            read.onsuccess = () => {
                try {
                    const stored: IGenome | undefined = read.result;
                    if (!stored || !isEqual(stored.chromosomes, genome.chromosomes) ||
                        !isEqual(stored.publicFasta, genome.publicFasta)) {
                        throw new Error("This local assembly or its saved reference changed. Reopen the assembly and try again.");
                    }
                    if (next) stored.publicFasta = next;
                    else delete stored.publicFasta;
                    store.put(stored);
                    const all = store.getAll();
                    tx.oncomplete = () => resolve(all.result);
                } catch (error) {
                    tx.abort();
                    reject(error);
                }
            };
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
