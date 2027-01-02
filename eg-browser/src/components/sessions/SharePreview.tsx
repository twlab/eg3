import { useContext, useId, useMemo, useState } from "react";
import type { ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "@/lib/redux/slices/browserSlice";
import type { shareableView } from "@/lib/shareableView";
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
  const [limit, setLimit] = useState(pageSize);
  const total = tracks.length;
  // shareableView filters the original objects. Match by identity, since
  // labels, IDs and URLs may all repeat, especially in imported sessions.
  const included = useMemo(() => new Set(portable), [portable]);

  return (
    <div className="eg-share-details">
      <ul aria-label="Tracks in the current view" tabIndex={0}>
        {tracks.slice(0, limit).map((track, i) => {
          const keep = included.has(track);
          return (
            <li key={i} data-status={keep ? "included" : "omitted"}>
              <bdi>{displayName(track, i)}</bdi>
              <span>{keep ? "Included" : track.tracks?.length ? "Omitted · Local file in group" : "Omitted · Local file"}</span>
            </li>
          );
        })}
      </ul>
      {limit < total && (
        <button type="button" className="eg-panel-link" onClick={() => setLimit(limit + pageSize)}>
          Show more ({total - limit} remaining)
        </button>
      )}
      <p className="eg-panel-note">
        View settings, highlights and region sets are included. Recipients need access to the original data sources.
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
