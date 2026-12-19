import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSessionId } from "@/lib/redux/slices/browserSlice";
import { connectUcscHub, selectUcscHubs } from "@/lib/redux/slices/hubSlice";
import { connectHub, hubId } from "@/lib/ucscConnection";
import { listUcscHubs, loadUcscHub, type UcscHub } from "@/lib/ucscPublicHubs";
import useExpandedNavigationTab from "@/lib/hooks/useExpandedNavigationTab";
import { useHubAssemblies } from "./useHubAssemblies";
import "./UcscHubs.css";

export default function UcscDirectory() {
  useExpandedNavigationTab();
  const genomes = useHubAssemblies().map(config => config.id);
  const { push } = useNavigation();
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector(selectCurrentSessionId);
  const loaded = useAppSelector(selectUcscHubs);
  const [registry, setRegistry] = useState<UcscHub[]>();
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [currentOnly, setCurrentOnly] = useState(true);
  const [pending, setPending] = useState("");
  const [error, setError] = useState<{ id: string; message: string }>();
  const request = useRef<AbortController | null>(null);
  const scope = JSON.stringify(genomes);

  useEffect(() => {
    if (registry || failed) return;
    const controller = new AbortController();
    listUcscHubs(controller.signal).then(
      hubs => { if (!controller.signal.aborted) setRegistry(hubs); },
      () => { if (!controller.signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [registry, failed]);

  useEffect(() => {
    setPending("");
    setError(undefined);
    return () => request.current?.abort();
  }, [scope, sessionId]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (registry ?? []).filter(hub =>
      [hub.name, hub.description, ...hub.genomes].some(value => value.toLowerCase().includes(term))
    ).sort((a, b) => a.name.localeCompare(b.name));
  }, [registry, search]);

  function cancelPending() {
    request.current?.abort();
    setPending("");
    setError(undefined);
  }

  async function open(hub: UcscHub, genome: string) {
    const id = hubId(hub.url, genome);
    const show = () => push({ path: "choose-tracks", params: { id, expanded: "yes" } });
    cancelPending();
    if (loaded.some(item => item.id === id)) return show();
    const controller = new AbortController();
    request.current = controller;
    setPending(id);
    try {
      const result = await loadUcscHub(hub, genome, controller.signal);
      if (controller.signal.aborted) return;
      dispatch(connectUcscHub(connectHub(hub, genome, "public", result)));
      show();
    } catch (err) {
      if (!controller.signal.aborted) setError({
        id, message: err instanceof Error && !(err instanceof TypeError)
          ? err.message : "Could not read this hub through UCSC. Try again later.",
      });
    } finally {
      if (!controller.signal.aborted) setPending("");
    }
  }

  const sections = genomes.map(genome => ({ genome, hubs: matches.filter(hub => hub.genomes.includes(genome)) }));
  if (!currentOnly) sections.push({
    genome: "", hubs: matches.filter(hub => !genomes.some(id => hub.genomes.includes(id))),
  });
  const count = sections.reduce((sum, section) => sum + section.hubs.length, 0);
  return (
    <div className="ucsc-ui ucsc-directory">
      <div className="ucsc-controls">
        <input type="search" aria-label="Search hubs" placeholder="Search by name, description or assembly"
          value={search} onChange={event => setSearch(event.target.value)} />
        <div className="ucsc-toolbar">
          <label><input type="checkbox" checked={currentOnly}
            onChange={event => setCurrentOnly(event.target.checked)} /> Current {genomes.length > 1 ? "genomes" : "genome"} only</label>
          {registry && <span role="status">{count} {count === 1 ? "hub" : "hubs"}</span>}
          <button onClick={() => {
            cancelPending();
            push({ path: "remote-tracks", params: { hub: "yes" } });
          }}>Add hub from URL</button>
        </div>
      </div>
      {failed ? <div role="alert">
        Could not reach the UCSC directory. <button onClick={() => setFailed(false)}>Retry</button>
      </div> : !registry ? <p role="status">Loading UCSC hubs…</p> : <>
        <p className="ucsc-note">
          Browse the <a href="https://genome.ucsc.edu/cgi-bin/hgHubConnect" target="_blank" rel="noopener noreferrer">UCSC directory</a>.
          {" "}Files need HTTPS and browser access (CORS).
        </p>
        {!count && <p>{search.trim() ? "No hubs match your search." : "No hubs listed for this assembly."}</p>}
        {sections.map(({ genome, hubs }) => !!hubs.length && (
          <section key={genome}>
            <h3 className="ucsc-section">{genome || "Other assemblies · open a listed genome to load these hubs"}</h3>
            {hubs.map(hub => {
              const id = hubId(hub.url, genome);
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
      </>}
    </div>
  );
}
