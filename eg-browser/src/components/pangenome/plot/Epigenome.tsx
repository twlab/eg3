import { useMemo, useState } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import { downloadBlob } from "@/lib/figureDownload";
import type { SubgraphJson } from "../gbz/subgraph";
import { ptprn2Example } from "../hprc";
import { indexCpGs, linkedIndices, methylationDifference, type CpGCursor, type CpGIndex } from "./linkedCpGs";
import { nativeCpGKeys } from "./nativeCpGKeys";
import { SignalRows } from "./SignalRows";
import type { SignalTracks } from "./useSignalTracks";
import type { Span } from "./projection";
import type { NativeGene, NativeProfile } from "./nativeProfile";
import { profileTSV, scoresFor, type CpG } from "./profileProjection";
import { useNativeProfile, type Eligible, type ProfileCache } from "./useNativeProfiles";
import "./Epigenome.css";

export type { ProfileCache } from "./useNativeProfiles";

interface Props extends Span {
  graph: SubgraphJson;
  example: boolean;
  entries: (Eligible | undefined)[];
  cpg: number[];
  signals: SignalTracks;
  exportFigure: React.ReactNode;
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

function ProfileLane({ item, profile, save, inspect, start, end, signals, index, point, select }: Span & {
  index: CpGIndex; point?: number; select: (i?: number) => void;
  signals: SignalTracks; item: Eligible; profile?: NativeProfile; save: Props["save"]; inspect: Props["inspect"];
}) {
  const { map, donor } = item;
  const { range, reverse, sites } = map;
  const { loading, error, retry } = useNativeProfile(item, profile, save);
  const { data } = index;
  const nativeWidth = range.end - range.start;
  const x = (p: number) => 1000 * (reverse ? range.end - p : p - range.start) / nativeWidth;
  const width = end - start;
  const series = useMemo(() => {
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
    const nativeOnly = sites.filter(s => s.kind === "native").length;
    const nativeCount = sites.filter(s => s.kind !== "loss").length;
    return { lines, ribbon, measured, inserts, nativeOnly, nativeCount };
  }, [data, sites, map, width, nativeWidth]);
  const { lines, ribbon, measured, nativeOnly, nativeCount } = series;
  const active = point === undefined ? undefined : data[point];
  const genes = profile?.genes;
  // Keep intronic views informative and avoid letting short features
  // clipped by the left boundary displace a complete transcript.
  const shownGenes = useMemo(() => {
    const overlap = (gene: NativeGene) => Math.min(gene.end, range.end) - Math.max(gene.start, range.start);
    return [...(genes?.records ?? [])].sort((a, b) => overlap(b) - overlap(a)).slice(0, 3);
  }, [genes, range]);
  const geneNames = [...new Set(shownGenes.map(g => g.name))].join(", ");
  function valueAt(i: number) {
    const { site, score } = data[i];
    if (site.c === undefined) return "CpG loss";
    return score !== undefined ? num(score) + "%" : loading ? "Loading…" :
      profile?.ont.status === "ok" ? "No score" : "ONT unavailable";
  }
  function describe(i: number) {
    const { site } = data[i];
    return valueAt(i) + (site.c === undefined ? "" : " · C " + num(site.c + 1)) +
      (site.ref === undefined ? " · Native only" : " · Ref " + num(site.ref + 1));
  }

  function move(e: React.KeyboardEvent<SVGRectElement>) {
    if (!data.length) return;
    const i = point ?? 0;
    switch (e.key) {
      case "ArrowLeft": case "ArrowDown": select(Math.max(0, i - 1)); break;
      case "ArrowRight": case "ArrowUp": select(Math.min(data.length - 1, i + 1)); break;
      case "Home": select(0); break;
      case "End": select(data.length - 1); break;
      case "Escape": select(); break;
      case "Enter": if (active?.site.site !== undefined) inspect(active.site.site); break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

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

  return <div className="eg-profile-row" data-figure-row="profile" aria-busy={loading}
    data-failed={error || undefined} data-phase={donor.label.split("#")[1]}>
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
      {!loading && error && <button type="button" onClick={retry}>Retry tracks</button>}
    </div>
    <div className="eg-profile-graph">
      <div className="eg-profile-scale"><span>100%</span><span>0%</span></div>
      <svg viewBox="0 0 1000 106" preserveAspectRatio="none" aria-label={donor.label + " methylation and CAT transcripts"}>
        {series.inserts.map(({ x, width, size }) => <rect key={x} x={x} width={width}
          y={17} height={60} fill="var(--native)" opacity=".09"><title>{size} bp insertion</title></rect>)}
        <path d={ribbon} fill="currentColor" opacity=".18" />
        <path d="M0 4H1000M0 17H1000" stroke="currentColor" opacity=".65" />
        <path d="M0 25H1000M0 50H1000M0 76H1000" stroke="var(--panel-line)" />
        {Object.entries(lines).map(([kind, d]) => d && <path key={kind} data-kind={kind} d={d} strokeWidth={kind === "shared" ? 2 : 4}
          stroke="currentColor" vectorEffect="non-scaling-stroke" />)}
        <rect width={1000} height={81} fill="transparent"
          role={data.length ? "slider" : undefined} tabIndex={data.length ? 0 : undefined}
          aria-label={donor.label + " CpGs"} aria-valuemin={1} aria-valuemax={data.length || 1}
          aria-valuenow={(point ?? 0) + 1} aria-valuetext={data.length ? describe(point ?? 0) : undefined}
          onKeyDown={move} onBlur={() => select()}
          onFocus={e => { if (data.length && e.currentTarget.matches(":focus-visible")) select(point ?? 0); }}
          onMouseMove={e => select(nearest(e))} onMouseLeave={() => select()}
          onClick={e => {
            const at = nearest(e);
            const site = at === undefined ? undefined : data[at].site.site;
            if (site !== undefined) inspect(site);
          }} />
        <Genes genes={shownGenes} x={x} reverse={reverse} />
      </svg>
      {series.inserts.map(({ x, width, size }) => width > 120 &&
        <span key={x} className="eg-profile-insertion" style={{ left: (x + width / 2) / 10 + "%" }}>{size} bp insertion</span>)}
      {active && <>
        <span className="eg-profile-guide" aria-hidden="true" data-kind={active.site.kind}
          style={{ left: active.at / 10 + "%" }}>
          <i style={{ top: active.site.c === undefined ? 10 : active.score === undefined ? 75 : 74 - .49 * active.score }} />
        </span>
        <span className="eg-profile-tip" style={active.at < 500 ? { right: 4 } : { left: 4 }}>
          <b>{valueAt(point!)}</b>
          {active.site.c !== undefined && <span>C {num(active.site.c + 1)}</span>}
        </span>
      </>}
    </div>
    <SignalRows signals={signals} label={donor.label} />
  </div>;
}

export default function Epigenome({ graph, example, exportFigure, entries, cpg, signals, reference, haplotypes, start, end, sourceHash, profiles, save, inspect }: Props) {
  const [error, setError] = useState(false);
  const [cursor, setCursor] = useState<CpGCursor>();
  const keys = useMemo(() => entries.map(item => item &&
    nativeCpGKeys(graph, item.donor.label, item.donor.contig, item.map)), [entries, graph]);
  const indices = useMemo(() => entries.map((item, i) => item &&
    indexCpGs(item.map, { start, end }, keys[i]!, scoresFor(profiles[item.donor.label]))),
    [entries, start, end, keys, profiles]);
  const points = linkedIndices(indices, cursor);
  const calls = points.map((point, i) => point === undefined ? undefined : indices[i]?.data[point]);
  const active = cursor && calls[cursor.row];
  const pair = entries.length === 2 && entries.every(Boolean);
  const delta = pair ? methylationDifference(calls[0]?.score, calls[1]?.score) : undefined;
  const referenceCall = active?.site.ref;
  function context() {
    if (!active) return;
    if (calls.some(c => c?.site.kind === "loss")) return "CpG loss";
    if (pair && calls.some(c => !c)) return active.key === undefined ? "Unresolved graph pair" : "No matching pair";
    if (active.site.kind === "native") return pair ? "Shared graph CpG" : undefined;
    return active.site.kind === "gain" ? "CpG gain" : "Shared CpG";
  }
  const detail = context();
  const target = example ? indices[0]?.byKey.get(ptprn2Example.ref1 - 1) : undefined;
  function select(row: number, index?: number) {
    if (index === undefined) setCursor(undefined);
    else if (cursor?.row !== row || cursor.index !== index) setCursor({ row, index });
  }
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
      {target !== undefined && <button type="button" className="eg-graph-button eg-profile-example"
        aria-pressed={calls[0]?.site.ref === ptprn2Example.ref1 - 1}
        onClick={e => {
          const clear = points[0] === target;
          select(0, clear ? undefined : target);
          if (!clear) {
            const graphs = e.currentTarget.closest(".eg-profile")?.querySelectorAll(".eg-profile-graph");
            graphs?.[1]?.scrollIntoView({ block: "nearest" });
          }
        }}>
        {ptprn2Example.label} · CpG {num(ptprn2Example.ref1)}
      </button>}
      <button type="button" className="eg-graph-button" disabled={!cpg.length} onClick={() => inspect(cpg[0])}>Inspect CpG substitutions ({cpg.length})</button>
      <button type="button" className="eg-graph-button" onClick={download} disabled={!loaded.length || loaded.length < entries.filter(Boolean).length}>Export CpGs</button>
      {signals.actions}
      {exportFigure}
    </div>
    {error && <p role="alert">Could not save CpGs. Check your download settings.</p>}
    <div className="eg-profile-axis"><b>{reference}</b><div>
      <span>{num(start + 1)}</span>
      {active && <span className="eg-profile-comparison" role="status">
        {referenceCall === undefined ? "Native only" : "Ref " + num(referenceCall + 1)}
        {detail && " · " + detail}
        {delta && <strong title="Difference in percentage points">{haplotypes[0]} − {haplotypes[1]} &nbsp; {delta}</strong>}
      </span>}
      <span>{num(end)}</span>
    </div></div>
    {entries.map((item, i) => item ? <ProfileLane signals={signals} item={item} key={item.donor.label}
      index={indices[i]!} point={points[i]} select={index => select(i, index)}
      profile={profiles[item.donor.label]} save={save} inspect={inspect} start={start} end={end} />
      : <p className="eg-graph-message" data-figure-row="unavailable" data-path={haplotypes[i]} key={i}>{haplotypes[i]} · {siteCatalog?.hprc
        ? "Choose one complete donor interval up to 150 kb with a matching assembly."
        : "The HPRC release 2 genome catalog is unavailable on this site."}</p>)}
    <div className="eg-profile-note">Hover or use arrow keys to compare CpGs. Differences are in percentage points (pp). Click a mapped CpG for sequence.</div>
  </section>;
}
