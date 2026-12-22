import { useEffect, useRef, useState } from "react";
import CollectionsWorker from "@/lib/collections.worker?worker&inline";
import { collectionSource, type Category, type Filters, type Result } from "@/lib/collections";
import { siteConfig } from "@/lib/siteConfig";

type Page = Extract<Result, { count: number }>;
type SearchResult = { matches?: Page; error?: string };
interface Job {
  category: Category;
  worker?: Worker;
  error?: string;
  page: number;
}

// Keep each index in its worker for the lifetime of this panel. Only two
// catalogs may be downloading or parsing at once, even during a retry.
export function createCollectionSearch(genome: string, categories: readonly Category[],
  update: (category: Category, value: SearchResult) => void) {
  const jobs = new Map<Category, Job>(categories.map(category => [category, { category, page: 0 }]));
  const loading = new Set<Job>();
  let query = "";

  function run(job: Job) {
    const filters: Filters = { query, page: job.page, assay: "", output: "" };
    job.worker?.postMessage(filters);
  }

  function stop(job: Job) {
    loading.delete(job);
    job.worker?.terminate();
    job.worker = undefined;
  }

  function startNext() {
    for (const job of jobs.values()) {
      if (!query || loading.size >= 2) break;
      if (job.worker || job.error) continue;
      const { category } = job;
      const fail = (message: string) => {
        stop(job);
        job.error = message;
        update(category, { error: message });
        startNext();
      };
      const unavailable = "The catalog reader could not start.";
      try {
        const worker = job.worker = new CollectionsWorker();
        loading.add(job);
        worker.onmessage = ({ data }: MessageEvent<Result>) => {
          if (job.worker !== worker) return;
          if ("error" in data) fail(data.error);
          else if ("assays" in data) {
            // Facets arrive once the index is ready. Search only the latest query.
            loading.delete(job);
            run(job);
            startNext();
          } else if (data.query === query && data.page === job.page) {
            update(category, { matches: data });
          }
        };
        worker.onerror = () => { if (job.worker === worker) fail(unavailable); };
        worker.postMessage(collectionSource(genome, category, siteConfig.genomeCatalogUrl));
      } catch {
        fail(unavailable);
      }
    }
  }

  return {
    search(next: string) {
      query = next;
      for (const job of jobs.values()) {
        job.page = 0;
        if (!query && loading.has(job)) stop(job);
        if (query && job.worker && !loading.has(job)) run(job);
      }
      startNext();
    },
    retry(category: Category) {
      const job = jobs.get(category);
      if (!job?.error) return;
      job.error = undefined;
      update(category, {});
      startNext();
    },
    setPage(category: Category, page: number) {
      const job = jobs.get(category);
      if (!query || !job?.worker || loading.has(job)) return;
      job.page = page;
      run(job);
    },
    stop() {
      query = "";
      jobs.forEach(stop);
    },
  };
}

export function useCollectionSearch(genome: string, categories: readonly Category[], query: string) {
  const [results, setResults] = useState<Partial<Record<Category, SearchResult>>>({});
  const search = useRef<ReturnType<typeof createCollectionSearch> | null>(null);
  useEffect(() => {
    setResults({});
    const manager = createCollectionSearch(genome, categories, (category, value) =>
      setResults(prev => ({ ...prev, [category]: value })));
    search.current = manager;
    return manager.stop;
  }, [genome, categories]);
  useEffect(() => {
    search.current?.search(query);
  }, [genome, categories, query]);
  return categories.map(category => {
    const { matches, error } = results[category] ?? {};
    return {
      category,
      matches: matches?.query === query ? matches : undefined,
      error,
      retry: () => search.current?.retry(category),
      setPage: (page: number) => search.current?.setPage(category, page),
    };
  });
}
