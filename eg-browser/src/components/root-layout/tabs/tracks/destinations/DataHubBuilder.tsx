import { lazy, Suspense, useMemo, useState } from "react";
import {
  ArrowDownIcon, ArrowDownTrayIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon,
  CodeBracketIcon, DocumentDuplicateIcon, PlusIcon, TrashIcon,
} from "@heroicons/react/24/outline";
import { DataHubParser, type ITrackModel } from "wuepgg3-track";
import Button from "@/components/ui/button/Button";
import { TrackFileInput } from "@/components/ui/input/FileInput";
import type { NavigationComponentProps } from "@/components/core-navigation/NavigationStack";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { addTracks, selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { addCustomTracksPool, selectCustomTracksPool } from "@/lib/redux/slices/hubSlice";
import { compileHub, exampleHub, fromView, type HubRow, type HubContext } from "@/lib/hubBuilder/hub";
import { batchTracks } from "@/lib/hubBuilder/batch";
import { localHubTracks, ONE_TRACK_FILE_LIST } from "@/lib/localHub";
import { TRACK_TYPES, TYPES_NEED_INDEX } from "./RemoteTracks";
import { TRACK_TYPES as LOCAL_TYPES } from "./LocalTracks";
import HubTrackEditor from "./HubTrackEditor";
import "./TrackImport.css";
import "./DataHubBuilder.css";

const HubSheet = lazy(() => import("./HubSheet"));
const formats = (groups: Record<string, string[]>) => Object.values(groups).flat()
  .filter(t => !["cool", "dbedgraph"].includes(t.toLowerCase()));
const web = formats(TRACK_TYPES);
const localTypes = formats(LOCAL_TYPES);
const pageSize = 20;

function download(json: string, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function ViewTracks({ tracks, context, rows, add }: {
  tracks: ITrackModel[]; context: HubContext; rows: HubRow[]; add: (items: HubRow[]) => void;
}) {
  const [selected, setSelected] = useState(new Set<string>());
  const choices = useMemo(() => {
    const seen = new Set(rows.map(row => row.url));
    const result: HubRow[] = [];
    for (const track of tracks) {
      const item = fromView(track, context);
      if (!item || seen.has(item.url)) continue;
      seen.add(item.url);
      result.push(item);
    }
    return result;
  }, [tracks, context, rows]);
  const checked = choices.filter(item => selected.has(item.url));
  if (!choices.length) return <p role="status">No new public file tracks in this view. Paste URLs or use a spreadsheet.</p>;
  return <>
    <p className="eg-import-hint">Public file tracks on {context.genome} only. Review names, display settings, Sample and Assay before sharing.</p>
    <div className="eg-hub-choices">
      {choices.map(row => <label key={row.url} title={row.url}>
        <input type="checkbox" checked={selected.has(row.url)} onChange={e => {
          const next = new Set(selected);
          if (e.target.checked) next.add(row.url);
          else next.delete(row.url);
          setSelected(next);
        }} />
        <span>{row.label}</span><small>{row.type}</small>
      </label>)}
    </div>
    <div className="eg-hub-line">
      <button className="eg-import-link" onClick={() => setSelected(new Set(
        checked.length === choices.length ? [] : choices.map(row => row.url)))}>
        {checked.length === choices.length ? "Select none" : "Select all"}
      </button>
      <Button backgroundColor="tint" disabled={!checked.length} onClick={() => add(checked)}>Add selected ({checked.length})</Button>
    </div>
  </>;
}

type Source = "URLs" | "Spreadsheet" | "From view" | "Local files";

export default function DataHubBuilder({ params }: NavigationComponentProps) {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  return session ? <Builder key={session.id + session.genomeId} tracks={session.tracks}
    genome={session.genomeId} startLocal={params?.mode === "local"} /> : null;
}

function Builder({ genome, tracks, startLocal }: { genome: string; tracks: ITrackModel[]; startLocal: boolean }) {
  const dispatch = useAppDispatch();
  const custom = useAppSelector(selectCustomTracksPool);
  const [source, setSource] = useState<Source>(startLocal ? "Local files" : "URLs");
  const [adding, setAdding] = useState(true);
  const [urls, setUrls] = useState("");
  const [files, setFiles] = useState(new Map<string, File>());
  const [rows, setRows] = useState<HubRow[]>([]);
  const [edit, setEdit] = useState(-1);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const local = source === "Local files";
  const choices = local ? localTypes : web;
  const context = useMemo(() => {
    const types = new Set(choices.map(t => t.toLowerCase()));
    const indexed = new Set(local ? [...types].filter(t => !ONE_TRACK_FILE_LIST.includes(t)) : TYPES_NEED_INDEX);
    return { types, indexed, genome, localFiles: local ? files : undefined };
  }, [choices, genome, local, files]);
  const { issues, entries, json, valid, shown } = useMemo(() => compileHub(rows, context), [rows, context]);
  const filename = local ? "hub.config.json" : genome.replace(/[^a-z0-9._-]+/gi, "_") + ".hub.json";
  const count = rows.length;
  const invalid = issues.filter(list => list.length).length;
  const sources: Source[] = local && count ? ["Local files"] : ["URLs", "Spreadsheet", "From view"];
  if (!count) sources.push("Local files");

  function resetMessage() {
    setError("");
    setStatus("");
  }

  function update(next: HubRow[], open = -1, position = page * pageSize) {
    setConfirmReset(false);
    setRows(next);
    setEdit(open);
    setPage(Math.floor(Math.max(0, Math.min(position, next.length - 1)) / pageSize));
    setLoaded(false);
    setPreview(false);
    resetMessage();
  }

  function append(items: HubRow[]) {
    if (!items.length) return;
    if (count + items.length > 5000) return setError("Build a hub with at most 5,000 tracks.");
    const next = [...rows, ...items];
    const first = next.findIndex(row => !context.types.has(row.type));
    update(next, first, first >= 0 ? first : count);
    setUrls("");
    setAdding(false);
  }

  function addFiles(selected: File[]) {
    const current = new Map(files);
    for (const file of selected) {
      if (file.name === "hub.config.json" || file.name.startsWith(".")) continue;
      if (current.has(file.name)) return setError("Already selected " + file.name + ". Choose only new files.");
      if (/\.(ixx?|csi)$/i.test(file.name)) return setError("Local hubs cannot use Trix or CSI indexes. Use a web hub for those files.");
      current.set(file.name, file);
    }
    const result = batchTracks([...current.keys()], true);
    if (result.errors.length) return setError(result.errors[0]);
    if (!result.tracks.length) return setError("Choose the data files and their indexes together.");
    if (result.tracks.length > 5000) return setError("Build a hub with at most 5,000 tracks.");
    const invalidIndex = result.tracks.find(item => item.indexUrl && ONE_TRACK_FILE_LIST.includes(item.type));
    if (invalidIndex) return setError("Remove the unnecessary index for " + invalidIndex.name + ".");
    const added = result.tracks.filter(item => !files.has(item.url));
    setFiles(current);
    if (added.length) append(added);
    else {
      update(rows);
      setAdding(false);
    }
  }

  function remove(i: number) {
    if (local) {
      const next = new Map(files);
      for (const suffix of ["", ".tbi", ".bai", ".names.tsv.gz"]) next.delete(rows[i].url + suffix);
      setFiles(next);
    }
    if (count === 1) setAdding(true);
    update(rows.filter((_, j) => j !== i));
  }

  function move(i: number, direction: number) {
    const next = rows.slice();
    const to = i + direction;
    [next[i], next[to]] = [next[to], next[i]];
    update(next, edit === i ? to : edit === to ? i : edit, to);
  }

  function load() {
    if (!valid || loaded) return;
    resetMessage();
    if (local) {
      const result = localHubTracks(entries, [...files.values()]);
      if (result.warning) return setError(result.warning);
      const visible = new Set(tracks.map(track => track.fileObj));
      const fresh = result.tracks.filter(track => !visible.has(track.fileObj));
      if (fresh.length) dispatch(addTracks(fresh));
      setStatus("Added " + fresh.length + (fresh.length === 1 ? " local track." : " local tracks.") +
        (fresh.length < result.tracks.length ? " Already loaded files kept their settings." : ""));
    } else {
      const models = new DataHubParser().getTracksInHub(entries, filename, genome);
      const visible = new Set(tracks.map(track => track.url));
      const defaults = models.filter(track => track.showOnHubLoad && !visible.has(track.url));
      const available = new Set(custom.map(track => track.url));
      if (defaults.length) dispatch(addTracks(defaults));
      dispatch(addCustomTracksPool([...custom, ...models.filter(track => !available.has(track.url))]));
      const existing = models.some(track => visible.has(track.url) || available.has(track.url));
      setStatus("Added " + defaults.length + (defaults.length === 1 ? " new track" : " new tracks") +
        " to the view." + (existing ? " Existing tracks kept their settings." : "") +
        " Find the hub in Track Facet Table → Custom.");
    }
    setLoaded(true);
  }

  async function copy() {
    resetMessage();
    try {
      await navigator.clipboard.writeText(json);
      setStatus("JSON copied.");
    } catch {
      setError("Select the preview text to copy it, or download the JSON file.");
    }
  }

  return <section className="eg-import eg-hub-build" aria-label="Data hub builder">
    <header className="eg-hub-line">
      <div><strong>{local ? "Local hub" : "Web hub"}</strong><span>{genome}</span></div>
      <div className="eg-hub-line">
        {count > 0 && !confirmReset && <button type="button" className="eg-import-link"
          onClick={() => setConfirmReset(true)}>Start over</button>}
        <a className="eg-import-link" href="https://epgg.github.io/datahub/datahub#builder" target="_blank" rel="noopener noreferrer">Hub guide ↗</a>
      </div>
    </header>
    {confirmReset && <div className="eg-hub-line">
      <span>Clear this draft? Loaded tracks will stay in view.</span>
      <div className="eg-hub-line">
        <button type="button" className="eg-import-link" onClick={() => setConfirmReset(false)}>Keep draft</button>
        <Button outlined onClick={() => {
          update([]);
          setUrls("");
          setFiles(new Map());
          setSource(startLocal ? "Local files" : "URLs");
          setAdding(true);
        }}>Clear draft</Button>
      </div>
    </div>}
    {adding && <div className="eg-hub-add">
      <div className="eg-hub-sources">
        {sources.map(item => <button key={item} type="button" aria-pressed={item === source}
          onClick={() => { resetMessage(); setSource(item); }}>{item}</button>)}
      </div>
      {source === "URLs" && <>
        <label className="eg-import-field">
          <span>Track URLs</span>
          <textarea value={urls} rows={4} onChange={e => setUrls(e.target.value)}
            placeholder={"https://example.org/peaks.bed.gz\nhttps://example.org/signal.bw"} />
        </label>
        <p className="eg-import-hint">One file per line. Include matching index URLs or add them when editing a track.</p>
        <div className="eg-hub-line">
          {genome === "hg38" && !count ? <button type="button" className="eg-import-link" onClick={() => append(exampleHub())}>Try an example</button>
            : <span className="eg-import-hint">Use files for {genome}.</span>}
          <Button backgroundColor="tint" disabled={!urls.trim()} onClick={() => {
            if (urls.length > 8 * 1024 * 1024 || new Blob([urls]).size > 8 * 1024 * 1024) {
              return setError("Paste up to 8 MiB of URLs.");
            }
            const result = batchTracks(urls.split(/\r?\n/), false);
            if (result.errors.length) setError(result.errors[0]);
            else append(result.tracks);
          }}>Add to hub</Button>
        </div>
      </>}
      {source === "Spreadsheet" && <Suspense fallback={<p role="status">Opening spreadsheet import…</p>}>
        <HubSheet genome={genome} add={append} />
      </Suspense>}
      {source === "From view" && <ViewTracks tracks={tracks} context={context} rows={rows} add={append} />}
      {local && <TrackFileInput label="Choose track files or drop them here" mode="files" onFilesChange={addFiles}
        hint="Select data and matching indexes. The hub will contain file names only." />}
      {count > 0 && <button type="button" className="eg-import-link" onClick={() => { setAdding(false); resetMessage(); }}>Cancel</button>}
    </div>}
    {count > 0 && <>
      <div className="eg-hub-line">
        <strong>{count.toLocaleString()} {count === 1 ? "track" : "tracks"} <small>· {shown} open on load</small></strong>
        {!adding && !preview && <button type="button" className="eg-import-link" onClick={() => {
          setAdding(true); setEdit(-1); resetMessage();
        }}><PlusIcon width={15} aria-hidden /> Add tracks</button>}
      </div>
      {preview ? <pre tabIndex={0} className="eg-hub-json" aria-label="Hub JSON">{json}</pre> : <>
        <div className="eg-hub-table">
          <div className="eg-hub-head">
            <strong>Track</strong>
            {!local && <span>On load</span>}
            <span>Order</span>
          </div>
          {rows.slice(page * pageSize, (page + 1) * pageSize).map((row, j) => {
            const i = page * pageSize + j;
            const label = row.label || row.name || "Track " + (i + 1);
            const change = (patch: Partial<HubRow>) => update(rows.map((item, k) => i === k ? { ...item, ...patch } : item), edit);
            const searchable = local ? row.type === "refbed" && files.has(row.url + ".names.tsv.gz")
              : row.searchIndex === null || row.searchIndex || row.searchTrix;
            const Toggle = edit === i ? ChevronDownIcon : ChevronRightIcon;
            return <div key={i} className="eg-hub-item" data-edit={edit === i}>
              <div className="eg-hub-row">
                <button aria-expanded={edit === i} aria-label={"Edit " + label} title={row.url}
                  onClick={() => setEdit(edit === i ? -1 : i)}>
                  <Toggle width={15} aria-hidden />
                  <i style={{ backgroundColor: row.color || "var(--panel-border)" }} />
                  <span>{label}<small>{row.type || "Choose type"}{searchable && " · Gene search"}</small></span>
                </button>
                {!local && <label><input aria-label={"Show " + label + " on load"} type="checkbox"
                  checked={row.show !== false} onChange={e => change({ show: e.target.checked })} /></label>}
                <button className="eg-hub-icon" aria-label={"Move " + label + " up"} title="Move up" disabled={!i}
                  onClick={() => move(i, -1)}><ArrowUpIcon width={15} /></button>
                <button className="eg-hub-icon" aria-label={"Move " + label + " down"} title="Move down" disabled={i === count - 1}
                  onClick={() => move(i, 1)}><ArrowDownIcon width={15} /></button>
                <button className="eg-hub-icon" aria-label={"Remove " + label} title="Remove from hub"
                  onClick={() => remove(i)}><TrashIcon width={16} /></button>
              </div>
              {edit === i && <HubTrackEditor row={row} formats={choices} context={context} change={change} />}
              {!!issues[i].length && <p className="eg-import-error">{issues[i].join(" ")}</p>}
            </div>;
          })}
        </div>
        {count > pageSize && <div className="eg-hub-line">
          <button className="eg-import-link" disabled={!page} onClick={() => { setEdit(-1); setPage(page - 1); }}>Previous</button>
          <span>{page * pageSize + 1}–{Math.min(count, (page + 1) * pageSize)} of {count}</span>
          <button className="eg-import-link" disabled={(page + 1) * pageSize >= count}
            onClick={() => { setEdit(-1); setPage(page + 1); }}>Next</button>
        </div>}
      </>}
      {valid ? <p className="eg-import-hint">{local
        ? "Save hub.config.json beside the files. All local tracks open together."
        : "Expand a track to edit it. Unchecked tracks stay available in Track Facet Table → Custom. Review URLs before sharing."}</p>
        : <div role="alert" className="eg-import-error">
          <button className="eg-import-link" onClick={() => {
            const first = issues.findIndex(list => list.length > 0);
            setPage(Math.floor(first / pageSize));
            setEdit(first);
          }}>Review {invalid} {invalid === 1 ? "track" : "tracks"} with errors</button>
        </div>}
      <div className="eg-import-actions">
        <button type="button" className="eg-import-link" disabled={!valid} onClick={() => {
          setPreview(!preview); setAdding(false); resetMessage();
        }}><CodeBracketIcon width={16} />{preview ? "Edit tracks" : "Preview JSON"}</button>
        {preview && <Button outlined onClick={copy} leftIcon={<DocumentDuplicateIcon width={15} />}>Copy JSON</Button>}
        <Button outlined disabled={!valid || loaded} onClick={load}>{loaded ? "Loaded" : "Load hub"}</Button>
        <Button backgroundColor="tint" disabled={!valid} onClick={() => download(json, filename)}
          leftIcon={<ArrowDownTrayIcon width={16} aria-hidden />}>Download JSON</Button>
      </div>
    </>}
    {error && <div className="eg-import-error" role="alert">{error}</div>}
    {status && <div role="status">{status}</div>}
    {!count && <p className="eg-import-hint">{local ? "Keep hub.config.json with your original files and indexes."
      : "Build a WashU JSON file without uploading data. File contents and server access are checked only when tracks load."}</p>}
  </section>;
}
