import { useEffect, useMemo, useState } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import { downloadBlob } from "@/lib/figureDownload";
import type { SubgraphJson } from "../gbz/subgraph";
import type { Span } from "./projection";
import { traceSequence } from "./sequence";
import { nativeCandidate, type NativeCandidate } from "./nativeLocusLink";
import type { NativeGene, NativeProfile } from "./nativeProfile";
import { projectProfile, profileTSV, referenceDNA, scoresFor, type CpG, type ProfileMap } from "./profileProjection";
import "./Epigenome.css";

type Eligible = { map: ProfileMap; donor: NativeCandidate };
export type ProfileCache = Record<string, NativeProfile>;
interface Props extends Span {
  graph: SubgraphJson;
  reference: string;
  haplotypes: string[];
  sourceHash?: string;
  inspect: (site: number) => void;
  profiles: ProfileCache;
  save: (key: string, value: NativeProfile) => void;
}

const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const clamp = (x: number) => Math.min(1000, Math.max(0, x));

function Genes({ genes, x, reverse }: { genes: NativeGene[]; x: (p: number) => number; reverse: boolean }) {
  return <>{genes.slice(0, 3).map((gene, i) => {
    const y = 86 + i * 7;
    const left = clamp(x(reverse ? gene.end : gene.start)), right = clamp(x(reverse ? gene.start : gene.end));
    const direction = (gene.strand === "+") !== reverse ? 1 : -1;
    let path = "M" + left + " " + y + "H" + right;
    for (let j = left + 12; j < right - 10; j += 40) {
      path += "M" + j + " " + (y - 2) + "l" + direction * 3 + " 2l" + -direction * 3 + " 2";
    }
    return <g key={i}>
      <title>{gene.name + " · " + gene.id + " · " + num(gene.start + 1) + "–" + num(gene.end) + " (" + gene.strand + ")"}</title>
      <path d={path} stroke="currentColor" fill="none" />
      {gene.exons.filter(e => e.end > gene.start && e.start < gene.end).map((exon, j) => {
        const a = clamp(x(exon.start)), b = clamp(x(exon.end));
        return a === b ? null : <rect key={j} x={Math.min(a, b)} y={y - 2.5} height="5" width={Math.max(1, Math.abs(a - b))} fill="currentColor" />;
      })}
    </g>;
  })}</>;
}

function ProfileLane({ item, profile, save, inspect, start, end }: Span & {
  item: Eligible; profile?: NativeProfile; save: Props["save"]; inspect: Props["inspect"];
}) {
  const { map, donor } = item;
  const { range, reverse, sites } = map;
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [point, setPoint] = useState<number>();
  const key = donor.label;
  useEffect(() => {
    const catalog = siteCatalog;
    if (!catalog || (profile && !retry)) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]);
    async function query() {
      try {
        const { loadNativeProfile } = await import("./nativeProfile");
        const data = await loadNativeProfile(donor, catalog!, signal);
        signal.throwIfAborted();
        save(key, data);
        setRetry(0);
      } catch {
        if (!abort.signal.aborted) { setFailed(true); setRetry(0); }
      }
    }
    void query();
    return () => abort.abort();
  }, [key, donor, save, profile, retry]);
  const nativeWidth = range.end - range.start;
  const x = (p: number) => 1000 * (reverse ? range.end - p : p - range.start) / nativeWidth;
  const width = end - start;
  const series = useMemo(() => {
    const scores = scoresFor(profile);
    const data = sites.map(site => {
      const { c, ref } = site;
      const fraction = c === undefined ? (ref! - start + 1) / width
        : (reverse ? range.end - c - 1 : c - range.start + 1) / nativeWidth;
      return { site, at: fraction * 1000, score: c === undefined ? undefined : scores.get(c) };
    }).sort((a, b) => a.at - b.at);
    const lines: Record<CpG["kind"] | "missing", string> = { shared: "", native: "", gain: "", loss: "", missing: "" };
    let measured = 0;
    for (const { at, site, score } of data) {
      const move = "M" + at.toFixed(2) + " ";
      if (site.kind === "loss") lines.loss += move + "4v13";
      else if (score !== undefined) {
        lines[site.kind] += move + "76V" + (74 - .49 * score).toFixed(2);
        measured++;
      } else lines.missing += move + "73v4";
    }
    const ribbon = map.ribbons.map(r => "M" + 1000 * r.start / width + " 4H" + 1000 * r.end / width +
      "L" + 1000 * r.right / nativeWidth + " 17H" + 1000 * r.left / nativeWidth + "Z").join("");
    const inserts = map.ribbons.slice(1).flatMap((right, i) => {
      const left = map.ribbons[i];
      const size = right.left - left.right;
      if (size < 1 || left.end !== right.start) return [];
      return [{ size, x: 1000 * left.right / nativeWidth, width: 1000 * size / nativeWidth }];
    });
    return { data, lines, ribbon, measured, inserts };
  }, [sites, profile, map, width, nativeWidth, start, reverse, range]);
  const { data, lines, ribbon, measured } = series;
  const active = point === undefined ? undefined : data[point];
  const genes = profile?.genes;
  // Keep intronic views informative and avoid letting short features
  // clipped by the left boundary displace a complete transcript.
  const shownGenes = useMemo(() => {
    const overlap = (gene: NativeGene) => Math.min(gene.end, range.end) - Math.max(gene.start, range.start);
    return [...(genes?.records ?? [])].sort((a, b) => overlap(b) - overlap(a)).slice(0, 3);
  }, [genes, range]);
  const loading = !!retry || (!failed && !profile);
  const error = failed || profile?.ont.status === "error" || genes?.status === "error";
  const geneNames = [...new Set(shownGenes.map(g => g.name))].join(", ");
  const nativeOnly = sites.filter(s => s.kind === "native").length;
  const nativeCount = sites.filter(s => s.kind !== "loss").length;

  function nearest(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = (e.clientX - rect.left) / rect.width * 1000;
    let lo = 0, hi = data.length;
    while (lo < hi) {
      const i = (lo + hi) >>> 1;
      if (data[i].at < pos) lo = i + 1;
      else hi = i;
    }
    if (lo && (!data[lo] || data[lo].at - pos > pos - data[lo - 1].at)) lo--;
    return data[lo] && Math.abs(pos - data[lo].at) * rect.width <= 9000 ? lo : undefined;
  }

  return <div className="eg-profile-row" data-phase={donor.label.split("#")[1]}>
    <div className="eg-profile-label">
      <strong>{donor.label}</strong>
      <span>{donor.contig} {reverse ? "−" : "+"}</span>
      <span>{num(range.start + 1)}–{num(range.end)}</span>
      <b>{loading ? "Reading tracks…" : profile?.ont.status === "ok"
        ? measured + " / " + nativeCount + " CpGs measured" : "ONT unavailable"}</b>
      {nativeOnly > 0 && <span className="eg-profile-native">{nativeOnly} native only</span>}
      <span title={geneNames}>{genes?.status === "ok"
        ? genes.records.length ? geneNames + " · " + Math.min(genes.records.length, 3) + "/" + genes.records.length + " CAT" : "No CAT transcripts"
        : !loading && "CAT unavailable"}</span>
      {!loading && error && <button type="button" onClick={() => { setFailed(false); setRetry(x => x + 1); }}>Retry tracks</button>}
    </div>
    <div className="eg-profile-graph">
      <div className="eg-profile-scale"><span>100%</span><span>0%</span></div>
      <svg viewBox="0 0 1000 106" preserveAspectRatio="none" aria-label={key + " methylation and CAT transcripts"}>
        {series.inserts.map(({ x, width, size }) => <rect key={x} x={x} width={width}
          y={17} height={60} fill="var(--native)" opacity=".09"><title>{size} bp insertion</title></rect>)}
        <path d={ribbon} fill="currentColor" opacity=".18" />
        <path d="M0 4H1000M0 17H1000" stroke="currentColor" opacity=".65" />
        <path d="M0 25H1000M0 50H1000M0 76H1000" stroke="var(--panel-line)" />
        {Object.entries(lines).map(([kind, d]) => d && <path key={kind} data-kind={kind} d={d} strokeWidth={kind === "shared" ? 2 : 4}
          stroke="currentColor" vectorEffect="non-scaling-stroke" />)}
        {active && <line x1={active.at} x2={active.at} y1={1} y2={105} stroke="var(--panel-text)" strokeDasharray="2 2" />}
        <rect width={1000} height={81} fill="transparent" onMouseMove={e => setPoint(nearest(e))} onMouseLeave={() => setPoint(undefined)}
          onClick={e => {
            const at = nearest(e);
            const site = at === undefined ? undefined : data[at].site.site;
            if (site !== undefined) inspect(site);
          }} />
        <Genes genes={shownGenes} x={x} reverse={reverse} />
      </svg>
      {!active && series.inserts.map(({ x, width, size }) => width > 120 &&
        <span key={x} className="eg-profile-insertion" style={{ left: (x + width / 2) / 10 + "%" }}>{size} bp insertion</span>)}
      {active && <span className="eg-profile-tip" style={active.at < 500 ? { right: 4 } : { left: 4 }}>
        {active.site.ref !== undefined && "Ref " + num(active.site.ref + 1) + " · "}
        {active.site.c === undefined ? "No CpG" : "C " + num(active.site.c + 1) + " · " +
          (active.score === undefined ? profile?.ont.status === "ok" ? "No data" : "Unavailable" : num(active.score) + "%")}
      </span>}
    </div>
  </div>;
}

export default function Epigenome({ graph, reference, haplotypes, start, end, sourceHash, profiles, save, inspect }: Props) {
  const [error, setError] = useState(false);
  const { entries, cpg } = useMemo(() => {
    const view = { start, end };
    const { rows, cpg } = traceSequence(graph, view, reference, haplotypes);
    const ref = referenceDNA(rows[0], view);
    const entries = haplotypes.map(label => {
      const matches = rows.filter(row => row.lane.label === label);
      if (matches.length !== 1) return;
      const donor = nativeCandidate(matches[0].lane, siteCatalog);
      const map = donor && projectProfile(ref, matches[0], view);
      if (donor && map) return { donor, map };
    });
    return { entries, cpg };
  }, [graph, start, end, reference, haplotypes]);
  const loaded = entries.flatMap(entry => {
    if (!entry) return [];
    const { donor, map } = entry;
    const profile = profiles[donor.label];
    return profile ? [{ label: donor.label, contig: donor.contig, map, profile }] : [];
  });
  function download() {
    try {
      const text = profileTSV(loaded, reference, sourceHash ?? "");
      downloadBlob(new Blob([text], { type: "text/tab-separated-values" }), "haplotype-CpGs-" + (start + 1) + ".tsv");
    } catch { setError(true); }
  }
  return <section className="eg-pg-plot eg-profile" aria-label="Haplotype epigenomes">
    <div className="eg-profile-top">
      <b>ONT 5mC</b>
      <span>Shared CpG</span><span>Gain</span><span>Loss</span><span>Native only</span><span>No score</span>
      <button type="button" className="eg-graph-button" disabled={!cpg.length} onClick={() => inspect(cpg[0])}>Inspect CpG substitutions ({cpg.length})</button>
      <button type="button" className="eg-graph-button" onClick={download} disabled={!loaded.length || loaded.length < entries.filter(Boolean).length}>Export CpGs</button>
    </div>
    {error && <p role="alert">Could not save CpGs. Check your download settings.</p>}
    <div className="eg-profile-axis"><b>{reference}</b><div><span>{num(start + 1)}</span><span>{num(end)}</span></div></div>
    {entries.map((item, i) => item ? <ProfileLane item={item} key={item.donor.label}
      profile={profiles[item.donor.label]} save={save} inspect={inspect} start={start} end={end} />
      : <p className="eg-graph-message" key={i}>{haplotypes[i]} · {siteCatalog?.hprc
        ? "Choose one complete donor interval up to 150 kb with a matching assembly."
        : "The HPRC release 2 genome catalog is unavailable on this site."}</p>)}
    <div className="eg-profile-note">Ribbons link GRCh38 to each native axis. Click a mapped CpG for sequence. CAT shows up to three transcripts.</div>
  </section>;
}
