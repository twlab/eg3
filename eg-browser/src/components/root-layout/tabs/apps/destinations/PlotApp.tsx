import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpenIcon, PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ColorPicker, Feature, GenomeSerializer, HELP_LINKS, RegionSet, type Genome } from "wuepgg3-track";
import Button from "@/components/ui/button/Button";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, type BrowserSession } from "@/lib/redux/slices/browserSlice";
import { PlotReadError, plotRegions, readPlotSignal } from "@/lib/regionPlot";
import RegionSetSelector from "./region-set/RegionSetSelector";
import {
  analysisHeader, weightedHeader, analysisRegions, binCounts, fileLimit, matchingTrack, plotTracks, readAnalysis, trackSource,
  type GeneKind, type PlotAnalysis, type HeatMatrix,
} from "./plotAnalysis";
import { genePlotRows, isPair, scatterMeans, weightedGenePlotRows, weightedScatterMeans, PlotSignalError } from "./plotData";
import Plot from "./Plot";
import { inputLayout } from "./plotHeat";
import "./AppForms.css";

const descriptions = {
  box: "Each box shows the distribution across regions at one position.",
  line: "Each line shows the signal across one region.",
  heatmap: "Each row shows the signal across one region.",
};

export default function PlotApp({ scatter }: { scatter: boolean }) {
  useExpandedNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const config = useCurrentGenome();
  const genome = useMemo(() => config && GenomeSerializer.deserialize(config).genome, [config]);
  if (!session || !genome) return null;
  return <AnalysisForm key={session.id + ":" + session.genomeId} session={session} genome={genome} scatter={scatter} />;
}

type SavedInputs = Pick<PlotAnalysis, "version" | "regions" | "flanking" | "setName" | "tracks">;

function Coverage({ result }: { result: PlotAnalysis }) {
  if (result.version !== 2) return;
  const totals = result.kind === "scatter" ? [result.means.map(({ xBases, yBases }) => Math.min(xBases, yBases))]
    : [result, ...(result.comparisons ?? [])].map(matrix =>
      matrix.coveredBases!.map(row => row.reduce((total, bases) => total + bases, 0)));
  const notes = totals.flatMap((track, index) => {
    let partial = 0, missing = 0;
    track.forEach((count, i) => {
      const { start, end } = result.regions[i];
      if (!count) missing++;
      else if (count < end - start) partial++;
    });
    if (!partial && !missing) return [];
    const label = totals.length > 1 ? result.tracks[index].label + " · " : "";
    return [label + partial + " partial · " + missing + (result.kind === "scatter" ? " unpaired" : " without data")
      + " of " + result.regions.length + " regions."];
  });
  if (!notes.length) return;
  return <p role="status" className="eg-plot-coverage">
    <strong>Coverage</strong> · {notes.join(" ")} See covered bases in the table.
  </p>;
}

function AnalysisForm({ session, genome, scatter }: { session: BrowserSession; genome: Genome; scatter: boolean }) {
  const sets = session.regionSets ?? [];
  const tracks = useMemo(() => plotTracks(session.tracks, session.genomeId), [session.tracks, session.genomeId]);
  const [setId, setSetId] = useState("");
  const [trackIds, setTrackIds] = useState(scatter ? ["", ""] : [""]);
  const [kind, setKind] = useState<GeneKind>("box");
  const heat = !scatter && kind === "heatmap";
  const [weighted, setWeighted] = useState(true);
  const [bins, setBins] = useState(50);
  const [size, setSize] = useState(12);
  const [color, setColor] = useState(scatter ? "blue" : "rgb(214,12,140)");
  const [result, setResult] = useState<PlotAnalysis>();
  const [saved, setSaved] = useState<SavedInputs>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [revision, setRevision] = useState(0);

  const plotted = useMemo(() => result && (result.kind === "scatter"
    ? { ...result, size, color } : { ...result, color }), [result, size, color]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function clearResult() {
    setResult(undefined);
    setError("");
  }

  function display(analysis: PlotAnalysis) {
    setResult(analysis);
    // Reinitialize gestures even if the new file has the same chart type.
    setRevision(n => n + 1);
  }

  async function open(file: File) {
    setError("");
    setBusy(true);
    try {
      if (file.size > fileLimit) throw new Error("Choose an analysis JSON file up to 32 MiB.");
      const analysis = readAnalysis(await file.text(), scatter, session.genomeId, genome);
      const { regions, flanking, setName, tracks: sources } = analysis;
      setSaved({ version: analysis.version, regions, flanking, setName, tracks: sources });
      setSetId("saved");
      setWeighted(analysis.version === 2);
      setTrackIds(sources.map(source => matchingTrack(source, tracks)));
      setColor(analysis.color);
      if (analysis.kind === "scatter") setSize(analysis.size);
      else {
        setBins(analysis.dataPoints);
        setKind(analysis.kind);
      }
      display(analysis);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the analysis.");
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    const inputs = trackIds.map(id => tracks.find(track => String(track.id) === id)).filter(t => !!t);
    const x = inputs[0];
    const y = scatter ? inputs[1] : undefined;
    if (heat && (inputs.length !== trackIds.length || new Set(trackIds).size !== trackIds.length)) {
      setError("Choose a different numerical track for each heatmap.");
      return;
    }
    if (!setId || !x || (scatter && !y)) {
      setError("Select a region set and " + (scatter ? "both numerical tracks." : "a numerical track."));
      return;
    }
    clearResult();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const source = sets.find(set => "set:" + set.id === setId);
      const set = setId === "saved" ? saved : source && RegionSet.deserialize(source);
      if (set instanceof RegionSet && set.genomeName !== genome.getName()) {
        setError("Choose a region set from this assembly.");
        return;
      }
      // Imported intervals have already been flanked and clipped. Do not
      // reapply the strategy or look up a live set that happens to share a name.
      const regions = set instanceof RegionSet ? plotRegions(set, genome) :
        set?.regions.map(({ name, chr, start, end, strand }) =>
          Feature.deserialize({ name, locus: { chr, start, end }, strand }));
      if (!set || !regions?.length) {
        setError("Choose a region set with valid intervals for this genome.");
        return;
      }
      const { type, upstream, downstream } = set instanceof RegionSet ? set.flankingStrategy : set.flanking;
      const settings = {
        genome: session.genomeId, setName: set instanceof RegionSet ? set.name : set.setName,
        flanking: { type, upstream, downstream }, regions: analysisRegions(regions, genome),
        tracks: inputs.map(trackSource), color, selected: [], hidden: [], page: 0,
      };
      const first = await readPlotSignal(regions, x, weighted, controller.signal);
      if (y) {
        const second = y === x ? first : await readPlotSignal(regions, y, weighted, controller.signal);
        const scatterSettings = { ...settings, kind: "scatter" as const, size };
        const next: PlotAnalysis = weighted
          ? { ...scatterSettings, ...weightedHeader, means: weightedScatterMeans(regions, first, second) }
          : { ...scatterSettings, ...analysisHeader, means: scatterMeans(regions, first, second) };
        if (!next.means.some(isPair)) {
          setError("No regions have signal values in both tracks. Try other tracks or a different region set.");
          return;
        }
        display(next);
      } else {
        const gene = { ...settings, kind, dataPoints: bins };
        let next: PlotAnalysis;
        if (weighted) {
          const rows = weightedGenePlotRows(regions, first, bins);
          next = { ...gene, ...weightedHeader, values: rows.map(r => r.values), coveredBases: rows.map(r => r.coveredBases) };
        } else {
          next = { ...gene, ...analysisHeader, values: genePlotRows(regions, first, bins).map(r => r.values) };
        }
        if (!next.values.length) {
          setError("No signal values found in these regions. Try another track or region set.");
          return;
        }
        if (heat && inputs.length > 1) {
          // Read sequentially so the full-resolution records for the comparison
          // tracks can be released between panels. Reuse the same clipped loci.
          const comparisons: HeatMatrix[] = [];
          for (const track of inputs.slice(1)) {
            const signal = await readPlotSignal(regions, track, weighted, controller.signal);
            controller.signal.throwIfAborted();
            let matrix: HeatMatrix;
            if (weighted) {
              const rows = weightedGenePlotRows(regions, signal, bins);
              matrix = { values: rows.map(row => row.values), coveredBases: rows.map(row => row.coveredBases) };
            } else {
              matrix = { values: genePlotRows(regions, signal, bins).map(row => row.values) };
            }
            if (!matrix.values.length) {
              setError("No signal in " + track.label + " for these regions. Choose a different comparison.");
              return;
            }
            comparisons.push(matrix);
          }
          next.comparisons = comparisons;
        }
        if (heat) next.layout = inputLayout(next.regions);
        display(next);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof PlotSignalError || error instanceof PlotReadError) {
        setError(error.message);
        return;
      }
      setError("Couldn’t read these regions and tracks. Check that the files are available and try again.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  const openButton = <>
    <input ref={input} type="file" hidden accept=".json,application/json" onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) void open(file);
    }} />
    <Button outlined disabled={busy} leftIcon={<FolderOpenIcon width={16} aria-hidden />}
      onClick={() => input.current?.click()}>Open analysis</Button>
  </>;
  const message = busy ? <span role="status">Loading…</span> : error && <span role="alert">{error}</span>;
  if (!sets.length && !saved) return <>
    <div className="eg-app-form">
      <div className="eg-app-heading">
        <p>Create a region set below or open a saved analysis JSON.</p>
        {openButton}{message}
      </div>
    </div>
    <RegionSetSelector />
  </>;

  const extraTrack = heat && trackIds.length < 4 && tracks.length > trackIds.length
    ? tracks.find(t => !trackIds.includes(String(t.id))) : undefined;
  const usingSaved = saved && setId === "saved";
  const reopened = usingSaved && result?.regions === saved.regions;
  return <div className="eg-app-form">
    <div className="eg-panel-section">
      <div className="eg-app-row eg-app-plot-fields">
        <label className="eg-app-field">
          Region set
          <select disabled={busy} value={setId} onChange={e => {
            setSetId(e.target.value);
            setWeighted(e.target.value !== "saved" || saved?.version === 2);
            clearResult();
          }}>
            <option value="">Select region set</option>
            {saved && <option value="saved">Saved · {saved.setName}</option>}
            {sets.map(set => <option key={set.id} value={"set:" + set.id}>{set.name}</option>)}
          </select>
        </label>
        {trackIds.map((id, index) => (
          <div className="eg-plot-track" key={index}>
            <label className="eg-app-field">
              {scatter ? "Numerical track (" + (index ? "Y" : "X") + "-axis)" : index ? "Comparison " + index : "Numerical track"}
              <select value={id} disabled={busy} onChange={e => {
                setTrackIds(trackIds.map((value, i) => i === index ? e.target.value : value));
                clearResult();
              }}>
                <option value="">{usingSaved ? "Choose track to rerun" : "Select track"}</option>
                {tracks.map(track => <option key={track.id} value={track.id}>{track.label}</option>)}
              </select>
            </label>
            {heat && index > 0 && <button type="button" className="eg-app-icon" aria-label={"Remove comparison " + index}
              disabled={busy} onClick={() => { setTrackIds(trackIds.filter((_, i) => i !== index)); clearResult(); }}>
              <XMarkIcon width={17} />
            </button>}
          </div>
        ))}
        {extraTrack &&
          <Button outlined disabled={busy || !trackIds[0]} leftIcon={<PlusIcon width={15} />} onClick={() => {
            setTrackIds([...trackIds, String(extraTrack.id)]);
            clearResult();
          }}>Compare track</Button>}
      </div>
      {usingSaved ? <p>
        {reopened ? "Showing saved values" : "Saved intervals"} from <strong>{saved.tracks.map(t => t.label).join(" × ")}</strong>.
        {" "}Choose tracks in this view and click Plot to recompute using the saved intervals.
      </p> : <p>
        {heat ? "Compare up to four bigWig or bedGraph tracks. The first track determines row order."
          : scatter ? "Choose two bigWig or bedGraph tracks from your current view."
          : "Choose a bigWig or bedGraph track from your current view."}{" "}
        <a href={HELP_LINKS.numerical} target="_blank" rel="noopener noreferrer">Numerical track guide</a>
      </p>}
    </div>
    <div className="eg-panel-section">
      <div className="eg-app-row eg-app-plot-options">
        {scatter ? <label className="eg-app-field">
          Marker size
          <input type="number" min="1" max="100" step="1" value={size}
            onChange={e => setSize(Math.min(100, Math.max(1, Number.parseInt(e.target.value) || 1)))} />
        </label> : <>
          <label className="eg-app-field">
            Plot type
            <select value={kind} disabled={busy} onChange={e => {
              const next = e.target.value as GeneKind;
              setKind(next);
              if (next !== "heatmap") setTrackIds(trackIds.slice(0, 1));
              if (result && result.kind !== "scatter") {
                setResult({ ...result, kind: next, tracks: result.tracks.slice(0, 1), comparisons: undefined,
                  layout: next === "heatmap" ? inputLayout(result.regions) : undefined, hidden: [], page: 0, view: undefined });
              }
            }}>
              <option value="box">Box</option>
              <option value="line">Line</option>
              <option value="heatmap">Heatmap</option>
            </select>
          </label>
          <label className="eg-app-field">
            Data points
            <select value={bins} disabled={busy} onChange={e => { setBins(Number(e.target.value)); clearResult(); }}>
              {binCounts.map(n => <option key={n}>{n}</option>)}
            </select>
          </label>
        </>}
        <label className="eg-app-field eg-plot-average">
          Average
          <select disabled={busy} value={weighted ? "bases" : "legacy"} onChange={e => {
            setWeighted(e.target.value === "bases");
            clearResult();
          }}>
            <option value="bases">Covered bases</option>
            <option value="legacy">{scatter ? "Records (legacy)" : "Record ends (legacy)"}</option>
          </select>
        </label>
        {(scatter || (kind === "box" && result)) &&
          <ColorPicker color={color} label={scatter ? "Marker color" : "Box color"} onChange={({ hex }) => setColor(hex)} />}
      </div>
      <p>{scatter ? "Each point compares two tracks in one region." : descriptions[kind] + " Bins run 5′ to 3′."}{" "}
        {weighted ? "Each covered base counts equally. Gaps are excluded and zeros count." :
          scatter ? "Legacy mode counts each record equally, regardless of its length." :
            "Legacy mode assigns a whole record to its end bin. Empty bins count as zero."}
      </p>
      {result && <Coverage result={result} />}
      <div className="eg-app-row">
        <Button disabled={busy} onClick={run}>Plot</Button>
        {openButton}
        {message}
      </div>
    </div>
    {plotted && <div className="eg-app-preview">
      <Plot key={revision + plotted.kind} analysis={plotted} genome={genome} />
    </div>}
  </div>;
}
