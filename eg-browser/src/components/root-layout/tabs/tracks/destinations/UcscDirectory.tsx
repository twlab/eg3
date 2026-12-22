import { useState } from "react";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import { hubId } from "@/lib/ucscConnection";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useHubAssemblies } from "./useHubAssemblies";
import { useUcscDirectory } from "./useUcscDirectory";
import "./UcscHubs.css";

export default function UcscDirectory() {
  useExpandedNavigationTab();
  const genomes = useHubAssemblies().map(config => config.id);
  const { push } = useNavigation();
  const [search, setSearch] = useState("");
  const [currentOnly, setCurrentOnly] = useState(true);
  const directory = useUcscDirectory(genomes, search, true, currentOnly);
  const { ready, count, cancelPending } = directory;
  return (
    <div className="ucsc-ui ucsc-directory">
      <div className="ucsc-controls">
        <input type="search" aria-label="Search hubs" placeholder="Search by name, description or assembly"
          value={search} onChange={event => { cancelPending(); setSearch(event.target.value); }} />
        <div className="ucsc-toolbar">
          <label><input type="checkbox" checked={currentOnly}
            onChange={event => { cancelPending(); setCurrentOnly(event.target.checked); }} /> Current {genomes.length > 1 ? "genomes" : "genome"} only</label>
          {ready && <span role="status">{count} {count === 1 ? "hub" : "hubs"}</span>}
          <button onClick={() => {
            cancelPending();
            push({ path: "remote-tracks", params: { hub: "yes" } });
          }}>Add hub from URL</button>
        </div>
      </div>
      {ready && <>
        <p className="ucsc-note">
          Browse the <a href="https://genome.ucsc.edu/cgi-bin/hgHubConnect" target="_blank" rel="noopener noreferrer">UCSC directory</a>.
          {" "}Files need HTTPS and browser access (CORS).
        </p>
        {!count && <p>{search.trim() ? "No hubs match your search." : "No hubs listed for this assembly."}</p>}
      </>}
      <UcscResults directory={directory} />
    </div>
  );
}

export function UcscResults({ directory, inline = false, limit }: {
  directory: ReturnType<typeof useUcscDirectory>;
  inline?: boolean;
  limit?: number;
}) {
  const { ready, failed, retry, sections, loaded, pending, open, error } = directory;
  if (failed) return <div role="alert">
    Could not reach the UCSC directory. <button onClick={retry}>Retry</button>
  </div>;
  if (!ready) return <p role="status">Loading UCSC hubs…</p>;
  // Apply a preview limit across the whole directory, including comparisons.
  let remaining = limit ?? Infinity;
  const visible = sections.flatMap(({ genome, hubs }) => {
    if (!remaining) return [];
    const rows = hubs.slice(0, remaining);
    remaining -= rows.length;
    return [{ genome, hubs: rows }];
  });
  return <>
    {visible.map(({ genome, hubs }) => (
      <section key={genome}>
        <h3 className="ucsc-section">{genome ? (inline ? "UCSC · " : "") + genome : "Other assemblies · open a listed genome to load these hubs"}</h3>
        {hubs.map(hub => {
          const id = hubId(hub.url, genome, "public");
          const connected = loaded.find(item => item.id === id);
          return (
            <div className="ucsc-directory-row" key={id}>
              <div>
                <strong>{hub.name}</strong>
                {hub.name !== hub.description && <p>{hub.description}</p>}
                <div className="ucsc-links">
                  <span title={hub.genomes.join(", ")}>{hub.genomes.slice(0, 5).join(", ")}
                    {hub.genomes.length > 5 && ` +${hub.genomes.length - 5}`}</span>
                  {hub.descriptionUrl && <a href={hub.descriptionUrl} rel="noopener noreferrer" target="_blank">Info ↗</a>}
                </div>
                {error?.id === id && <p role="alert">{error.message}</p>}
              </div>
              {genome && <button className="ucsc-open" onClick={() => open(hub, genome)}
                disabled={pending === id}
                aria-label={`${connected ? "Reopen" : "Load"} ${hub.name} for ${genome}`}>
                {pending === id ? "Loading…" : connected ? "Reopen" : "Browse"}
              </button>}
            </div>
          );
        })}
      </section>
    ))}
  </>;
}
