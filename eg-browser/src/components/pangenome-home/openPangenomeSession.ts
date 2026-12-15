import {
  GenomeHubManager,
  localPathBounds,
  GRAPH_PART,
  PANGENOME_TRACK_TYPE,
} from "wuepgg3-track";
import type { DatabaseSummary, IGenome } from "wuepgg3-track";
import type { GraphFetchConfig } from "../genome-view/graphFetchConfig";

/* ══════════════════════════════════════════════════════════════════════════
   A pangenome's choices turned into what eg3 opens a view from.

   It opens the way eg3 opens any genome: a genome whose chromosome is the
   reference path's contig, as long as the graph has it, with the graph as a
   track - TrackManager lays every other track out along the graph, the way
   it does along an alignment (see fetchPangenomeData).

   The body is handleLoad of PangenomePicker.tsx, the start page before the
   home page, moved here unedited. That file was removed on 2026-12-14; its
   lines 42 to 102 are in git's history, last in commit 5380ce87. The genome is
   stored and handed back; the caller makes the session of it
   (createSession).
   ══════════════════════════════════════════════════════════════════════════ */

export async function openPangenomeSession(
  summary: DatabaseSummary,
  config: GraphFetchConfig,
): Promise<IGenome> {
  /* The picked path's range, which sets how long the contig is - and
     so how far the view can pan. The start page measures it when the
     path is picked; only a Load before that has finished measures it. */
  const bounds =
    config.range ??
    (await localPathBounds(summary.id, {
      sample: config.sample,
      contig: config.contig,
    }));
  const [start, end] = config.interval.split("..").map(Number);
  /* Every row of the graph asks the same of the same database, so the
     band is fetched once for all of them. */
  const graph = {
    database: summary.id,
    ...(summary.url ? { url: summary.url } : {}),
    sample: config.sample,
    context: config.context,
    ...(config.haplotypes ? { haplotypes: config.haplotypes } : {}),
    /* And handed to the graph's fetches, which clip to it. */
    ...(bounds
      ? { range: { contig: config.contig, start: bounds.start, end: bounds.end } }
      : {}),
  };
  const hprc = config.tracks ?? [];
  const genome: IGenome = {
    id: `pangenome:${summary.name}:${config.sample}:${config.contig}`,
    name: `${config.sample} · ${summary.name}`,
    chromosomes: [
      { name: config.contig, length: Math.max(bounds?.end ?? end, end) },
    ],
    defaultRegion: `${config.contig}:${start}-${end}`,
    defaultTracks: [
      { type: "ruler", name: "Ruler" },
      /* The graph's own row, on the reference. */
      {
        type: PANGENOME_TRACK_TYPE,
        name: config.sample,
        options: { ...graph, part: GRAPH_PART, label: config.sample },
      },
      /* The sample tracks in the reference's own coordinates. */
      ...hprc.filter((track) => track.onReference),
      /* Each haplotype a row of its own, and its tracks under it: in
         its own coordinates, as a query genome the graph places. */
      ...(config.lanes ?? []).flatMap((key) => [
        {
          type: PANGENOME_TRACK_TYPE,
          name: key,
          options: { ...graph, part: key, label: key },
        },
        ...hprc
          .filter((track) => track.altPath === key)
          .map((track) => ({
            ...track,
            querygenome: key,
            metadata: { ...(track.metadata ?? {}), genome: key },
          })),
      ]),
    ],
    customGenome: true,
  };
  await GenomeHubManager.getInstance().putGenome(genome);
  return genome;
}
