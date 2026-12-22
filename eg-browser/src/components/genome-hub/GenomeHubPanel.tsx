import { useEffect, useState } from "react";
import type { IGenome } from "wuepgg3-track";
import { ArrowDownTrayIcon, MagnifyingGlassIcon, PencilSquareIcon, TrashIcon } from "@heroicons/react/24/outline";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { createSession } from "@/lib/redux/slices/browserSlice";
import { genomeLabel, selectCustomGenomes, selectCustomGenomesLoadStatus } from "@/lib/redux/slices/genomeHubSlice";
import { addCustomCollection, addGenomeToCollection, removeAssembliesFromAllCollections,
  selectCustomCollections } from "@/lib/redux/slices/settingsSlice";
import { setFocusCollection, setGenomePickerTab } from "@/lib/redux/slices/navigationSlice";
import { clearAllGenomes, refreshLocalGenomes, deleteCustomGenome } from "@/lib/redux/thunk/genome-hub";
import { prepareTracks } from "../genome-view/TrackRenderer";
import PanelDialog from "../ui/panel/PanelDialog";
import { downloadGenome } from "./downloadGenome";
import EditGenome from "./EditGenome";
import "./genomeManager.css";

interface Props {
  collection: string;
  onClose: () => void;
}

export default function GenomeHubPanel({ collection, onClose }: Props) {
  const dispatch = useAppDispatch();
  const genomes = useAppSelector(selectCustomGenomes);
  const status = useAppSelector(selectCustomGenomesLoadStatus);
  const collections = useAppSelector(selectCustomCollections);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<IGenome>();
  const [deleting, setDeleting] = useState<IGenome | "all">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (status === "idle") dispatch(refreshLocalGenomes());
  }, [dispatch, status]);

  const term = query.toLowerCase().trim();
  const rows = genomes.filter(g => genomeLabel(g).toLowerCase().includes(term) || g.id.toLowerCase().includes(term));

  function add(genome: IGenome) {
    dispatch(addCustomCollection(collection));
    dispatch(addGenomeToCollection({
      collectionName: collection, assemblyName: genome.id,
      genome: { name: genomeLabel(genome), assemblies: [], logoUrl: "", color: "white" },
    }));
    setMessage("Added " + genomeLabel(genome) + " to " + collection + ".");
  }

  async function remove() {
    if (!deleting || busy) return;
    setBusy(true);
    setError("");
    try {
      if (deleting === "all") await dispatch(clearAllGenomes()).unwrap();
      else await dispatch(deleteCustomGenome(deleting.id)).unwrap();
      dispatch(removeAssembliesFromAllCollections(deleting === "all" ? genomes : [deleting]));
      setDeleting(undefined);
      setMessage(deleting === "all" ? "Removed all custom genomes." : "Removed " + genomeLabel(deleting) + ".");
    } catch {
      setError("Could not delete the saved genome. Check browser storage and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (editing) return <EditGenome genome={editing} onBack={saved => {
    if (saved) {
      setMessage("Saved " + genomeLabel(saved) + ". Open it to start a new session.");
      setQuery("");
    }
    setEditing(undefined);
  }} />;

  if (deleting) {
    const cancel = () => { if (!busy) { setDeleting(undefined); setError(""); } };
    return <PanelDialog title={deleting === "all" ? "Delete all custom genomes?" : "Delete genome?"} onClose={cancel}>
      <div className="eg-genome-manager">
        <p>This removes <strong>{deleting === "all" ? "all " + genomes.length + " custom genomes" :
          genomeLabel(deleting) + " (" + deleting.id + ")"}</strong> and the associated collection shortcuts on this device.
          Sessions that use a removed assembly need its definition to reopen.</p>
        {error && <p role="alert" className="gm-error">{error}</p>}
        <div className="gm-footer">
          <button type="button" autoFocus className="eg-action eg-outline" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="button" className="eg-action gm-danger" disabled={busy} onClick={remove}>
            {deleting === "all" ? "Delete all" : "Delete genome"}
          </button>
        </div>
      </div>
    </PanelDialog>;
  }

  return <PanelDialog title="Manage genomes" width="43rem" onClose={onClose}>
    <div className="eg-genome-manager">
      {status === "failed" ? <div role="alert">Could not load genomes from this browser.{" "}
        <button className="gm-link" onClick={() => dispatch(refreshLocalGenomes())}>Retry</button>
      </div> : status !== "success" ? <p role="status">Loading saved genomes…</p> :
      !genomes.length ? <p>There are no custom genomes on this device. Open a project, import JSON or save an assembly from FASTA or sizes.</p> : <>
        <div className="gm-filter">
          <MagnifyingGlassIcon width={17} aria-hidden />
          <input type="search" aria-label="Find a saved genome" value={query} placeholder="Find by name or assembly ID"
            onChange={e => { setQuery(e.target.value); setMessage(""); }} />
          <span className="gm-note">{term && rows.length + " of "}{genomes.length} on this device</span>
        </div>
        {message && <p className="gm-status" role="status">{message}</p>}
        {!rows.length && <p>No genomes match this search.</p>}
        <ul>
          {rows.map(genome => {
            const name = genomeLabel(genome);
            const groups = Object.entries(collections ?? {}).filter(([, entries]) =>
              entries.some(entry => entry.name === name && entry.assemblies.includes(genome.id)));
            const count = genome.chromosomes.length;
            return <li key={genome.id} className="gm-row">
              <div className="gm-details">
                <div><strong>{name}</strong>{name !== genome.id && <code>{genome.id}</code>}</div>
                <p className="gm-note">{count.toLocaleString()} {count === 1 ? "sequence" : "sequences"} · {genome.defaultRegion}</p>
                <div className="gm-collections">
                  {groups.map(([group]) => <button key={group} type="button" className="gm-link"
                    title={"View " + group} onClick={() => {
                      dispatch(setFocusCollection(group));
                      dispatch(setGenomePickerTab("picker"));
                    }}>{group}</button>)}
                  {!groups.some(([group]) => group === collection) &&
                    <button className="gm-link" type="button" onClick={() => add(genome)}>+ Add to {collection}</button>}
                </div>
              </div>
              <div className="gm-actions">
                <button type="button" className="eg-action eg-outline" aria-label={"Open " + genome.id}
                  onClick={() => { prepareTracks(); dispatch(createSession({ genome })); }}>Open</button>
                <button type="button" className="eg-action eg-outline" aria-label={"Edit " + genome.id}
                  onClick={() => setEditing(genome)}><PencilSquareIcon width={16} aria-hidden />Edit</button>
                <button type="button" className="eg-panel-icon" onClick={() => downloadGenome(genome)}
                  title="Download JSON" aria-label={"Download JSON for " + genome.id}><ArrowDownTrayIcon width={17} aria-hidden /></button>
                <button type="button" className="eg-panel-icon" onClick={() => setDeleting(genome)}
                  title="Delete genome" aria-label={"Delete " + genome.id}><TrashIcon width={17} aria-hidden /></button>
              </div>
            </li>;
          })}
        </ul>
        <div className="gm-footer">
          <span className="gm-note">JSON includes saved links. Local data files stay on this device.</span>
          {genomes.length > 1 && !term && <button type="button" className="gm-link gm-delete"
            onClick={() => setDeleting("all")}>Delete all genomes</button>}
        </div>
      </>}
    </div>
  </PanelDialog>;
}
