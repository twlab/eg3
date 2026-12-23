import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowsRightLeftIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { generateUUID, GenomeSerializer, type IGenome } from "wuepgg3-track";
import { calculationScope } from "@/lib/calculationScope";
import { downloadBlob, figureName } from "@/lib/figureDownload";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { addTracks, selectCurrentSession, type BrowserSession } from "@/lib/redux/slices/browserSlice";
import { copyOnly } from "@/lib/rememberedFiles/storage";
import type { Calculation, CalculationMessage, CalculationResult } from "@/lib/trackCalculation";
import type { Operation } from "@/lib/trackMath";
import Calculator from "@/lib/trackCalculation.worker?worker";
import Button from "@/components/ui/button/Button";
import { plotTracks } from "./plotAnalysis";
import "./AppForms.css";

const operations = {
  subtract: "Subtract (A − B)",
  ratio: "Ratio (A / B)",
  log2: "Log₂ fold change",
  mean: "Mean of replicates",
  normalize: "Normalize (z-score)",
  smooth: "Smooth (bin average)",
};

const descriptions = {
  subtract: "Subtract B from A where both tracks have data.",
  ratio: "Divide A by B after adding the pseudocount to both. A zero denominator leaves a gap.",
  log2: "Take log₂ of (A + p) / (B + p). Both scores must be positive after adding the pseudocount p.",
  mean: "Average the replicates at each base covered by every selected track.",
  normalize: "Center the signal at its mean and divide by its standard deviation. Each covered base counts equally.",
  smooth: "Average covered bases in fixed bins aligned to chromosome start. Gaps and region boundaries split bins.",
};

const trackLetter = (i: number) => i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
const format = (n: number) => n.toLocaleString("en-US");
const score = (n: number) => String(+n.toPrecision(5));

export default function TrackCalculations() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const genome = useCurrentGenome();
  return session && genome
    ? <CalculationForm key={session.id + ":" + session.genomeId} session={session} genome={genome} />
    : <p className="eg-panel-section" role="status">Loading genome…</p>;
}

type Result = CalculationResult & { range: string; total: number; label: string; added?: { label: string; filename: string } };

function CalculationForm({ session, genome }: { session: BrowserSession; genome: IGenome }) {
  const dispatch = useAppDispatch();
  const config = useMemo(() => GenomeSerializer.deserialize(genome), [genome]);
  const tracks = useMemo(() => plotTracks(session.tracks, session.genomeId), [session.tracks, session.genomeId]);
  const [scope, setScope] = useState("view");
  const [operation, setOperation] = useState<Operation>(tracks.length === 1 ? "normalize" : "subtract");
  const [ids, setIds] = useState(() => [0, 1].map(i => tracks[i] ? String(tracks[i].id) : ""));
  const [name, setName] = useState("");
  const [pseudo, setPseudo] = useState("0");
  const [bin, setBin] = useState("100");
  const [result, setResult] = useState<Result>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);

  const single = operation === "normalize" || operation === "smooth";
  const divide = operation === "ratio" || operation === "log2";
  const fields = ids.slice(0, single ? 1 : operation === "mean" ? ids.length : 2);
  const chosen = fields.map(id => tracks.find(t => String(t.id) === id));
  const [a, b] = chosen.map(t => t?.label);
  const ratio = +pseudo > 0 ? `(${a} + ${+pseudo}) / (${b} + ${+pseudo})` : `${a} / ${b}`;
  const defaultName = a && (single || b) ? {
    subtract: a + " − " + b, ratio, log2: "log₂(" + ratio + ")",
    mean: "Mean of " + fields.length + " replicates", normalize: a + " z-score", smooth: a + " · " + bin + " bp",
  }[operation] : "Calculated track";
  const windows = useMemo(() => {
    try {
      return calculationScope(config, session, scope);
    } catch {
      return [];
    }
  }, [config, session, scope]);
  const total = windows.reduce((n, w) => n + w.end - w.start, 0);
  const [first] = windows;
  const region = windows.length === 1 ? first.chr + ":" + format(first.start + 1) + "–" + format(first.end)
    : format(windows.length) + " intervals";
  const saved = session.regionSets.find(s => "set:" + s.id === scope);
  const range = scope === "view" ? region : saved ? saved.name + " · " + region : "Select a region set";
  const busy = !!progress;

  function reset() {
    setError("");
    if (result?.added) setName("");
    setResult(undefined);
  }

  function stop() {
    active.current?.terminate();
    active.current = null;
    setProgress("");
  }

  function calculate() {
    reset();
    if (!total) return setError("Choose a valid view or saved region set first.");
    const inputs = chosen.filter(t => !!t);
    if (inputs.length !== fields.length) return setError("Choose a signal for each input.");
    if (new Set(fields).size !== fields.length) return setError("Choose different tracks for each input.");
    if (divide && (!pseudo.trim() || !Number.isFinite(+pseudo) || +pseudo < 0)) {
      return setError("Enter a pseudocount of zero or more.");
    }
    if (operation === "smooth" && (!Number.isSafeInteger(+bin) || +bin < 1)) {
      return setError("Enter a positive whole number of bases per bin.");
    }
    function fail() {
      stop();
      setError("Could not start the calculation. Check the source tracks and try again.");
    }
    try {
      const worker = new Calculator();
      active.current = worker;
      setProgress("Starting…");
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<CalculationMessage>) => {
        if (worker !== active.current) return;
        if ("progress" in data) return setProgress(data.progress);
        stop();
        if ("error" in data) setError(data.error);
        else setResult({ ...data, total, range, label: defaultName });
      };
      worker.postMessage({ windows, tracks: inputs, operation, binSize: +bin, pseudocount: +pseudo } satisfies Calculation);
    } catch {
      fail();
    }
  }

  const label = name.trim() || result?.label || defaultName;
  const parameter = divide ? "-p" + Number(pseudo) : operation === "smooth" ? "-" + bin + "bp" : "";
  const filename = result?.added?.filename ?? figureName("", "",
    [operation + parameter, session.genomeId, label].join("-")) + ".bedGraph";
  function add() {
    if (!result || result.added) return;
    const file = copyOnly(new File([result.data], filename, { type: "text/plain" }));
    // Treat the output exactly like a local text track. No blob URL, file
    // contents or source addresses are persisted with the session.
    dispatch(addTracks({
      id: generateUUID(), type: "bedgraph", name: filename, label, url: "",
      fileObj: file, isText: true, textConfig: {}, isSelected: false,
      options: { label, color: "#13759c", color2: "#bb4d38", ensemblStyle: false },
      metadata: {
        Calculation: operations[operation], Scope: result.range,
        ...(divide && { Pseudocount: pseudo }), ...(operation === "smooth" && { "Bin size (bp)": bin }),
      },
    }));
    setResult({ ...result, added: { label, filename } });
  }

  if (!tracks.length) return <div className="eg-app-form"><p className="eg-panel-section">
    Add a bigWig or bedGraph from the Tracks menu to calculate a signal. Reconnect any missing local files first.
  </p></div>;

  return <div className="eg-app-form eg-calc">
    <div className="eg-panel-section">
      <div className="eg-app-row">
        <label className="eg-app-field">Operation
          <select disabled={busy} value={operation} onChange={e => { reset(); setOperation(e.target.value as Operation); }}>
            {Object.entries(operations).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="eg-app-field">Scope
          <select disabled={busy} value={scope} onChange={e => { reset(); setScope(e.target.value); }}>
            <option value="view">Current view</option>
            {scope !== "view" && !saved && <option disabled value={scope}>Set unavailable</option>}
            {session.regionSets.map(s => <option key={s.id} value={"set:" + s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      <p>{descriptions[operation]}</p>
      <div className="eg-app-row eg-calc-inputs">
        {fields.map((id, i) => {
          const title = "Track " + trackLetter(i);
          return <div className="eg-calc-input" key={i}>
            {i === 1 && operation !== "mean" && <button type="button" className="eg-app-icon"
              disabled={busy} title="Swap inputs" aria-label="Swap inputs"
              onClick={() => { reset(); setIds([ids[1], ids[0], ...ids.slice(2)]); }}>
              <ArrowsRightLeftIcon width={17} />
            </button>}
            <label className="eg-app-field">{title}
              <select value={chosen[i] ? id : ""} disabled={busy} onChange={e => {
                reset(); setIds(ids.map((value, j) => i === j ? e.target.value : value));
              }}>
                <option value="">Choose track</option>
                {tracks.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            {i >= 2 && <button type="button" disabled={busy} className="eg-app-icon" aria-label={"Remove " + title}
              onClick={() => { reset(); setIds(ids.filter((_, j) => i !== j)); }}><XMarkIcon width={16} /></button>}
          </div>;
        })}
      </div>
      {operation === "mean" && <div><Button outlined disabled={busy || ids.length >= tracks.length} onClick={() => {
        reset(); setIds([...ids, ""]);
      }}>Add replicate</Button></div>}
      <div className="eg-app-row">
        {divide && <label className="eg-app-field eg-calc-number">Pseudocount
          <input type="number" disabled={busy} value={pseudo} min={0} step="any"
            onChange={e => { reset(); setPseudo(e.target.value); }} />
        </label>}
        {operation === "smooth" && <label className="eg-app-field eg-calc-number">Bin size (bp)
          <input type="number" disabled={busy} value={bin} min={1} step={1}
            onChange={e => { reset(); setBin(e.target.value); }} />
        </label>}
        <label className="eg-app-field">Track name
          <input placeholder={defaultName} disabled={busy || !!result?.added} maxLength={160} value={name}
            onChange={e => { setName(e.target.value); }} />
        </label>
      </div>
      <div className="eg-app-row">
        {busy ? <Button outlined onClick={stop}>Cancel</Button> : <Button onClick={calculate}>Calculate</Button>}
        <p role="status">{progress || genome.name + " · " + range + " · " + format(total) + " bp"}</p>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
    {result ? <div className="eg-panel-section eg-calc-result">
      <strong>{result.added?.label || label}</strong>
      <div className="eg-app-row">
        <span>{format(result.covered)} of {format(result.total)} bp covered</span>
        <span>Range {score(result.min)} to {score(result.max)}</span>
        <span>{format(result.count)} {result.count === 1 ? "row" : "rows"}</span>
      </div>
      <p>Local snapshot of {result.range}. Panning keeps these coordinates fixed. Download a copy to reopen it later.</p>
      <div className="eg-app-row">
        <Button onClick={add} disabled={!!result.added}>{result.added ? "Track added" : "Add track"}</Button>
        <Button outlined onClick={() => downloadBlob(result.data, filename)}>Download bedGraph</Button>
      </div>
      <div className="eg-calc-preview">
        <table>
          <caption>bedGraph preview · 0-based start, exclusive end</caption>
          <thead><tr><th>Chromosome</th><th>Start</th><th>End</th><th>Value</th></tr></thead>
          <tbody>{result.preview.map(({ chr, start, end, value }) =>
            <tr key={chr + ":" + start}><td>{chr}</td><td>{start}</td><td>{end}</td>
              <td title={String(value)}>{score(value)}</td></tr>)}</tbody>
        </table>
      </div>
    </div> : <p className="eg-panel-section">
      Uses the original signal values. Missing bases stay empty and measured zeros count. Results stay in this browser.
    </p>}
  </div>;
}
