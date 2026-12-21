import { sessionPosition } from "@/lib/sessionPosition";
import { createLocalFasta } from "@/lib/localFasta";
import { fastaPair, MAX_INDEX_BYTES, useLocalReference } from "@/lib/localReferences";
import type { BrowserSession } from "@/lib/redux/slices/browserSlice";
import type { IGenome, SequenceSource } from "wuepgg3-track";
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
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

async function readRegion(source: SequenceSource, region: DisplayedRegionModel, label: string): Promise<Result> {
  try {
    // Require one segment before the track reader merges nearby loci.
    const segments = region.getFeatureSegments();
    if (segments.length !== 1) return { error: "Choose a single interval on one chromosome." };
    const [record] = await source.getData(region);
    if (!record?.sequence || record.sequence.length !== segments[0].getLocus().getLength()) {
      return { error: "The reference has no complete sequence for this region." };
    }
    return { fasta: `>${label}\n${record.sequence}` };
  } catch (error) {
    if ("filename" in source && error instanceof Error && !(error instanceof DOMException)) {
      return { error: error.message };
    }
    return { error: "Could not read the reference sequence. Check the region and try again." };
  }
}

type SequenceProps = { source?: SequenceSource; region: DisplayedRegionModel };

function LocalReference({ session, genome }: { session: BrowserSession; genome: IGenome }) {
  const { reference, setReference } = useLocalReference(session);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  async function attach(files: FileList) {
    const pair = fastaPair(files);
    if (!pair) {
      setError("Choose the uncompressed FASTA and its .fai index together.");
      return;
    }
    const token = ++request.current;
    setError("");
    setBusy(true);
    try {
      if (pair.index.size > MAX_INDEX_BYTES) throw new Error("Choose a FASTA index up to 32 MB.");
      const source = await createLocalFasta(pair.fasta, await pair.index.text(), genome.chromosomes);
      if (request.current === token) setReference(session, source);
    } catch (err) {
      if (request.current === token) setError(err instanceof Error ? err.message : "Could not open the files.");
    } finally {
      if (request.current === token) setBusy(false);
    }
  }

  return <section className="eg-panel-section">
    <h2 className="eg-panel-heading">Reference DNA</h2>
    <div className="eg-app-row">
      <input hidden type="file" multiple ref={input} aria-label="Local FASTA and index"
        onChange={event => {
          if (event.target.files?.length) void attach(event.target.files);
          event.target.value = "";
        }} />
      <strong role="status">{reference?.source.filename ?? (genome.twoBitURL ? "Remote reference" : "No reference attached")}</strong>
      <button type="button" className="eg-action eg-outline" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Checking…" : reference ? "Replace files" : "Choose FASTA and index"}
      </button>
      {reference && <button type="button" className="eg-action eg-outline" disabled={busy}
        onClick={() => { setError(""); setReference(session); }}>Detach</button>}
    </div>
    <p className="eg-panel-note">{reference
      ? "Local to this session. Reconnect after refreshing." + (genome.twoBitURL ? " Detach to use the remote reference." : "")
      : "Select the uncompressed FASTA and its .fai index together. Both stay on this device."}</p>
    {error && <p role="alert">{error}</p>}
  </section>;
}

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

function BatchSequence({ source, region, initialQuery }: SequenceProps & { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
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
  const { reference } = useLocalReference(session);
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
  const local = reference?.source;
  const source = useMemo(() => local ?? (url ? new TwoBitSource(url) : undefined), [local, url]);

  return <div className="eg-app-form" key={session?.id}>
    {!config ? <p className="eg-panel-section" role="status">Loading genome…</p>
      : !region ? <p className="eg-panel-section" role="alert">Choose a valid region in the browser first.</p>
      : <>
        {session?.customGenome && genome ? <LocalReference session={session} genome={genome} />
          : !source && <p className="eg-panel-section" role="status">This assembly has no reference sequence file.</p>}
        <Fragment key={reference?.revision ?? 0}>
          <CurrentSequence key={region.currentRegionAsInput()} source={source} region={region} />
          <BatchSequence source={source} region={region}
            initialQuery={session?.customGenome ? (region.getWidth() <= SEQ_LIMIT ? region.currentRegionAsInput() : "") : defaultQueryList} />
        </Fragment>
      </>}
  </div>;
}

export default FetchSequence;
