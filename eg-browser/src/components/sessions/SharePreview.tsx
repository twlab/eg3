import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "@/lib/redux/slices/browserSlice";
import type { shareableView } from "@/lib/shareableView";
import { CORS_GUIDE, NETWORK_ERROR } from "wuepgg3-track/src/getRemoteData/trackFetchError";
import { shareTrackFiles } from "@/lib/shareTrackFiles";
import { batchSize, checkFiles, planAccess, rowAccess, type FileResult } from "@/lib/trackAccess";
import { GraphShareContext } from "../root-layout/GraphShareContext";
import "./sharePreview.css";

type Props = {
  session: BrowserSession;
  view: ReturnType<typeof shareableView>;
  online?: boolean;
};

const pageSize = 50;

// Some tracks use a signed URL as their display name. Never fall back to
// a source address, metadata or file object, including in titles or ARIA.
// Legacy hubs can also use a basename with the URL fragment attached.
const addressOrPath = /[?\\]|\/\/|(?:file|data|blob|https?):|(?:^|\s)(?:~?\/|\.\.?\/|[a-z]:\/)\S|\.\w+\/|[#&][\w.-]+=/i;

function displayName(track: ITrackModel, index: number) {
  for (const value of [track.options?.label, track.label, track.name]) {
    if (typeof value !== "string") continue;
    const label = value.trim();
    if (!label || label.length > 512 || addressOrPath.test(label)) continue;
    if (label !== track.url && label !== track.indexUrl) return label;
  }
  return "Track " + (index + 1);
}

export function ShareTrackList({ tracks, portable }: { tracks: ITrackModel[]; portable: ITrackModel[] }) {
  // Duplicate labels and IDs are common in imported sessions. The snapshot
  // filters the original track objects, so use identity for inclusion.
  const plan = useMemo(() => {
    const included = new Set(portable);
    const files = tracks.map(track => included.has(track) ? shareTrackFiles(track) : []);
    return { ...planAccess(files), included };
  }, [tracks, portable]);

  // A pinned panel can outlive an edit. Reorder or replace a source and
  // discard stale results. Panning and switching Share formats keep them.
  return <AccessList key={JSON.stringify(plan.urls)} tracks={tracks} plan={plan} />;
}

function AccessList({ tracks, plan }: {
  tracks: ITrackModel[];
  plan: ReturnType<typeof planAccess> & { included: Set<ITrackModel> };
}) {
  const [limit, setLimit] = useState(pageSize);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [results, setResults] = useState<FileResult[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const { urls, rows, included } = plan;
  const checking = progress !== null;
  const complete = results.length === urls.length;
  const remaining = complete ? urls.length : urls.length - results.length;
  const count = Math.min(remaining, batchSize);
  const batchLabel = count < urls.length ? `the first ${count} of ${urls.length} files`
    : count === 1 ? "1 file" : `${count} files`;
  const reports = useMemo(() => rows.map(row => rowAccess(row, results)), [rows, results]);
  const issues = reports.filter(report => report.problems.length).length;
  const visible = tracks.map((track, i) => ({ track, i })).filter(({ i }) =>
    !issues || !issuesOnly || reports[i].problems.length);
  const networkIssue = results.some(r => typeof r === "object" && r.problem === NETWORK_ERROR);
  const skipped = reports.some(report => report.skipped);

  async function startOrCancel() {
    if (active.current) {
      active.current.abort();
      active.current = null;
      setProgress(null);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const previous = complete ? [] : results;
    if (complete) {
      setResults([]);
      setIssuesOnly(false);
    }
    setProgress(0);
    const batch = urls.slice(previous.length, previous.length + count);
    const next = await checkFiles(batch, controller.signal, setProgress);
    if (controller.signal.aborted) return;
    active.current = null;
    setResults([...previous, ...next]);
    setProgress(null);
  }

  return (
    <div className="eg-share-details">
      {urls.length > 0 && (
        <div className="eg-access-tools">
          <button type="button" className="eg-access-button" onClick={startOrCancel}>
            {checking ? "Cancel check" : complete ? "Check again" : results.length ? "Check next " + count : "Check access"}
          </button>
          <span role="status">
            {checking ? `Checking files · ${results.length + progress} of ${urls.length}`
              : results.length ? `${results.length} of ${urls.length} files checked`
              : `Checks ${batchLabel} without cookies. Requests one byte per file. Only check sources you trust.`}
          </span>
          {issues > 0 && (
            <button type="button" className="eg-panel-link" aria-pressed={issuesOnly}
              onClick={() => { setIssuesOnly(!issuesOnly); setLimit(pageSize); }}>
              {issuesOnly ? "Show all tracks" : `Show issues (${issues})`}
            </button>
          )}
        </div>
      )}
      <ul aria-label="Tracks in the current view" tabIndex={0}>
        {visible.slice(0, limit).map(({ track, i }) => {
          const keep = included.has(track);
          const { problems, skipped, pending } = reports[i];
          const reachable = rows[i].length > 0 && !skipped && !pending && !problems.length;
          return (
            <li key={i} data-status={keep ? "included" : "omitted"}>
              <bdi>{displayName(track, i)}</bdi>
              <span>{keep ? "Included" : track.tracks?.length ? "Omitted · Local file in group" : "Omitted · Local file"}
                {reachable && <strong className="eg-access-ok"> · Reachable</strong>}
                {skipped && " · Check URL manually"}
              </span>
              {problems.map(problem => <strong key={problem} className="eg-access-error">{problem}</strong>)}
            </li>
          );
        })}
      </ul>
      {limit < visible.length && (
        <button type="button" className="eg-panel-link" onClick={() => setLimit(limit + pageSize)}>
          Show more ({visible.length - limit} remaining)
        </button>
      )}
      {networkIssue && (
        <p>Check the connection and the file host’s{" "}
          <a className="eg-panel-link" href={CORS_GUIDE} target="_blank" rel="noopener noreferrer">CORS setup</a>.
        </p>
      )}
      {skipped && <p>Checks skip URLs with queries, fragments or unsupported addresses. Shared links can still include them.</p>}
      <p className="eg-panel-note">
        {results.length ? "Reachable means this browser could read the file. Recipients still need access."
          : "View settings, highlights and region sets are included. Recipients need access to the original data sources."}
      </p>
    </div>
  );
}

export default function SharePreview({ session, view, online }: Props) {
  const id = useId();
  const graphOpen = useContext(GraphShareContext);
  const [open, setOpen] = useState(false);
  const total = session.tracks.length;
  const omitted = total - view.tracks.length;
  const expanded = open && total > 0;

  return (
    <div className="eg-share-preview">
      <button type="button" disabled={!total} aria-expanded={expanded} aria-controls={id}
        onClick={() => setOpen(!open)}>
        <strong>Track preview{online && " for next save"}</strong>
        <span>{view.tracks.length} included · {omitted} omitted</span>
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && <ShareTrackList tracks={session.tracks} portable={view.tracks} />}
      </div>
      {omitted > 0 && (
        <p>{expanded
          ? "To recreate omitted tracks, recipients need the original files and any indexes."
          : "Tracks that use local files are omitted."}</p>
      )}
      {view.pangenome ? (
        <p>The built-in pangenome comparison and selected haplotypes are included.</p>
      ) : session.pangenome || graphOpen ? (
        <p>The pangenome comparison is omitted{session.selectedRegionSet ? " in Region Set view" : ""}.</p>
      ) : null}
      {(view.pangenome || graphOpen) && <p>Custom pangenome graph and signal URLs are omitted.</p>}
      {online && session.customGenome && <p>Collaborators must install the same custom genome first.</p>}
      <p className="eg-panel-note">
        {online
          ? "Check track URLs for private data or access tokens before saving."
          : "Anyone with the link can read view settings and track URLs. Check for private data or access tokens."}
      </p>
    </div>
  );
}
