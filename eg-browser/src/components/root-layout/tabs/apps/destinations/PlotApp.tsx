import { useEffect, useMemo, useRef, useState } from "react";
import { FolderOpenIcon } from "@heroicons/react/24/outline";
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
  type GeneKind, type PlotAnalysis,
} from "./plotAnalysis";
import { genePlotRows, isPair, scatterMeans, weightedGenePlotRows, weightedScatterMeans, PlotSignalError } from "./plotData";
import Plot from "./Plot";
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
  let partial = 0;
  let missing = 0;
  if (result.kind === "scatter") {
    result.means.forEach(({ xBases, yBases }, i) => {
      const { start, end } = result.regions[i];
      if (!xBases || !yBases) missing++;
      else if (xBases < end - start || yBases < end - start) partial++;
    });
  } else {
    result.coveredBases.forEach((row, i) => {
      const { start, end } = result.regions[i];
      const n = row.reduce((total, bases) => total + bases, 0);
      if (!n) missing++;
      else if (n < end - start) partial++;
    });
  }
  if (!partial && !missing) return;
  return <p role="status" className="eg-plot-coverage">
    <strong>Coverage</strong> · {partial} partial · {missing} {result.kind === "scatter" ? "unpaired" : "without data"}
    {" "}of {result.regions.length} regions. See covered bases in the table.
  </p>;
}

function AnalysisForm({ session, genome, scatter }: { session: BrowserSession; genome: Genome; scatter: boolean }) {
  const sets = session.regionSets ?? [];
  const tracks = useMemo(() => plotTracks(session.tracks, session.genomeId), [session.tracks, session.genomeId]);
  const [setId, setSetId] = useState("");
  const [trackIds, setTrackIds] = useState(scatter ? ["", ""] : [""]);
  const [kind, setKind] = useState<GeneKind>("box");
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
    const x = tracks.find(track => String(track.id) === trackIds[0]);
    const y = tracks.find(track => String(track.id) === trackIds[1]);
    if (!setId || !x || (scatter && !y)) {
      setError("Select a region set and " + (scatter ? "both numerical tracks." : "a numerical track."));
      return;
    }
    clearResult();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const set = setId === "saved" ? saved : RegionSet.deserialize(sets[Number(setId)]);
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
        tracks: (y ? [x, y] : [x]).map(trackSource), color, selected: [], hidden: [], page: 0,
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
            {sets.map((set, index) => <option key={index} value={index}>{set.name}</option>)}
          </select>
        </label>
        {trackIds.map((id, index) => (
          <label className="eg-app-field" key={index}>
            {scatter ? "Numerical track (" + (index ? "Y" : "X") + "-axis)" : "Numerical track"}
            <select value={id} disabled={busy} onChange={e => {
              setTrackIds(trackIds.map((value, i) => i === index ? e.target.value : value));
              clearResult();
            }}>
              <option value="">{usingSaved ? "Choose track to rerun" : "Select track"}</option>
              {tracks.map(track => <option key={track.id} value={track.id}>{track.label}</option>)}
            </select>
          </label>
        ))}
      </div>
      {usingSaved ? <p>
        {reopened ? "Showing saved values" : "Saved intervals"} from <strong>{saved.tracks.map(t => t.label).join(" × ")}</strong>.
        {" "}Choose tracks in this view and click Plot to recompute using the saved intervals.
      </p> : <p>
        {scatter ? "Choose two" : "Choose a"} bigWig or bedGraph {scatter ? "tracks" : "track"} from your current view.{" "}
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
              if (result && result.kind !== "scatter") {
                setResult({ ...result, kind: next, hidden: [], page: 0, view: undefined });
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
    {result && <div className="eg-app-preview">
      <Plot key={revision + result.kind} analysis={result.kind === "scatter"
        ? { ...result, size, color } : { ...result, color }} />
    </div>}
  </div>;
}
