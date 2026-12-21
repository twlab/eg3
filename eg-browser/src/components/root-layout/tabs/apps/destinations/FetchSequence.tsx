import { sessionPosition } from "@/lib/sessionPosition";
import { useId, useMemo, useState } from "react";
import { CopyToClip, DisplayedRegionModel, TwoBitSource, GenomeSerializer, RegionSet } from "wuepgg3-track";
import "./FetchSequence.css";
import "./AppForms.css";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";

const SEQ_LIMIT = 10000;
const defaultQueryList = `chr6:52425276-52425961
chr1:10001000-10001400`;

type Result = { fasta: string } | { error: string };

async function readRegion(source: TwoBitSource, region: DisplayedRegionModel, label: string): Promise<Result> {
  try {
    // Require one segment before the track reader merges nearby loci.
    const segments = region.getFeatureSegments();
    if (segments.length !== 1) return { error: "Choose a single interval on one chromosome." };
    const [record] = await source.getData(region);
    if (!record?.sequence || record.sequence.length !== segments[0].getLocus().getLength()) {
      return { error: "The reference has no complete sequence for this region." };
    }
    return { fasta: `>${label}\n${record.sequence}` };
  } catch {
    return { error: "Could not read the reference sequence. Check the region and try again." };
  }
}

type SequenceProps = { source?: TwoBitSource; region: DisplayedRegionModel };

function CurrentSequence({ source, region }: SequenceProps) {
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const label = region.currentRegionAsInput();
  async function fetchCurrent() {
    if (!source) return;
    setResult(undefined);
    setBusy(true);
    setResult(await readRegion(source, region, label));
    setBusy(false);
  }
  const fasta = result && "fasta" in result ? result.fasta : "";
  return <section className="eg-panel-section">
    <h2 className="eg-panel-heading">Current region</h2>
    <div className="eg-app-row">
      <span>{label}</span>
      <button type="button" className="eg-action" disabled={busy || !source} onClick={fetchCurrent}>Fetch</button>
      {fasta && <>
        <CopyToClip value={fasta} />
        <button type="button" className="eg-action eg-outline" onClick={() => setResult(undefined)}>Clear</button>
      </>}
    </div>
    <p className="eg-panel-note">For the current view, zoom to 10 kb or less.</p>
    {busy && <p role="status">Fetching sequence…</p>}
    {result && "error" in result && <p role="alert">{result.error}</p>}
    {fasta && <pre className="FetchSequence-seq" tabIndex={0}>{fasta}</pre>}
  </section>;
}

function BatchSequence({ source, region }: SequenceProps) {
  const [query, setQuery] = useState(defaultQueryList);
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] = useState("");
  const [fasta, setFasta] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const id = useId();

  async function fetchList() {
    if (!source) return;
    setFasta("");
    setSkipped([]);
    const rows = query.split("\n").map((line, i) => ({ label: line.trim(), line: i + 1 }))
      .filter(row => row.label);
    if (!rows.length || rows.length > 100) {
      setValidation(rows.length ? "Enter up to 100 regions per batch." : "Enter at least one region.");
      return;
    }
    setValidation("");
    setBusy(true);
    const context = region.getNavigationContext();
    const results = await Promise.all(rows.map(async ({ label }): Promise<Result> => {
      try {
        const interval = context.parse(label);
        if (interval && interval.getLength() > SEQ_LIMIT) return { error: "Longer than 10 kb." };
        if (interval && interval.getLength() > 0) {
          return readRegion(source, new DisplayedRegionModel(context, ...interval), label);
        }
      } catch {
        // The parser throws on unknown chromosomes and returns nothing for malformed coordinates.
      }
      return { error: "Check the region name and coordinates." };
    }));
    setFasta(results.flatMap(item => "fasta" in item ? [item.fasta] : []).join("\n"));
    setSkipped(results.flatMap((item, i) => "error" in item
      ? [`Line ${rows[i].line} · ${rows[i].label} — ${item.error}`] : []));
    setBusy(false);
  }

  function changeQuery(value: string) {
    setQuery(value);
    setValidation("");
    setSkipped([]);
  }

  return <section className="eg-panel-section">
    <div className="eg-app-field">
      <label htmlFor={id} className="eg-panel-heading">List of regions</label>
      <span id={id + "-help"} className="eg-panel-note font-normal">
        Enter up to 100 regions, one per line. Regions longer than 10 kb are skipped.
      </span>
      <textarea id={id} value={query} readOnly={busy} onChange={event => changeQuery(event.target.value)}
        aria-invalid={!!validation} aria-describedby={id + (validation ? "-error" : "-help")} rows={8} spellCheck={false} />
    </div>
    <div className="eg-app-row">
      <button type="button" className="eg-action" disabled={busy || !source} onClick={fetchList}>Batch fetch</button>
      <button type="button" className="eg-action eg-outline" disabled={busy} onClick={() => changeQuery("")}>Reset</button>
      {fasta && <CopyToClip value={fasta} />}
    </div>
    {validation && <p role="alert" id={id + "-error"}>{validation}</p>}
    {busy && <p role="status">Fetching sequences…</p>}
    {skipped.length > 0 && <div role="alert">
      <strong>Skipped {skipped.length} {skipped.length === 1 ? "region" : "regions"}</strong>
      <ul className="FetchSequence-skipped" tabIndex={0}>
        {skipped.map(issue => <li key={issue}>{issue}</li>)}
      </ul>
    </div>}
    {fasta && <pre className="FetchSequence-seq" tabIndex={0}>{fasta}</pre>}
  </section>;
}

export function FetchSequence() {
  useExpandedNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const genome = useCurrentGenome();
  const config = useMemo(() => genome && GenomeSerializer.deserialize(genome), [genome]);
  const set = session?.selectedRegionSet;
  const position = set ? session.userViewRegion : session && sessionPosition(session);
  const region = useMemo(() => {
    if (!config) return;
    try {
      const context = set && position ? RegionSet.deserialize(set).makeNavContext() : config.navContext;
      if (set && position) context._isRegionSet = true;
      const interval = context.parse(position || config.defaultRegion);
      if (interval && interval.getLength() > 0) return new DisplayedRegionModel(context, ...interval);
    } catch {
      // Do not replace an invalid selection with a request for the entire genome.
    }
  }, [config, set, position]);
  const url = config?.twoBitURL;
  const source = useMemo(() => url ? new TwoBitSource(url) : undefined, [url]);

  return <div className="eg-app-form" key={session?.id}>
    {!config ? <p className="eg-panel-section" role="status">Loading genome…</p>
      : !region ? <p className="eg-panel-section" role="alert">Choose a valid region in the browser first.</p>
      : <>
        {!source && <p className="eg-panel-section" role="status">This assembly has no reference sequence file.</p>}
        <CurrentSequence key={region.currentRegionAsInput()} source={source} region={region} />
        <BatchSequence source={source} region={region} />
      </>}
  </div>;
}

export default FetchSequence;
