import { useEffect, useState } from "react";
import { useStore } from "react-redux";
import isEqual from "lodash/isEqual";
import { GenomeHubManager, type GenomeCoordinate, type IGenome } from "wuepgg3-track";
import { isSiteAssemblyId } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import type { AssemblyLink } from "@/lib/assemblyLink";
import { hasSiteGenome } from "@/lib/genomeCatalog";
import { interval } from "@/lib/genomeProject/model";
import { normalizeAssemblyUrl, readHostedAssembly } from "@/lib/hostedAssembly";
import { beginSessionOpen } from "@/lib/sessionOpen";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { createSession } from "@/lib/redux/slices/browserSlice";
import { selectCustomGenomeById, selectCustomGenomesLoadStatus } from "@/lib/redux/slices/genomeHubSlice";
import { addCustomCollection, addGenomeToCollection } from "@/lib/redux/slices/settingsSlice";
import { createLocalGenome, refreshLocalGenomes } from "@/lib/redux/thunk/genome-hub";
import PanelDialog from "../ui/panel/PanelDialog";
import { prepareTracks } from "../genome-view/TrackRenderer";
import { PublicFastaChoice } from "./PublicFastaChoice";
import "./assemblyBuilder.css";
import "./hostedAssembly.css";

interface Preview {
  source: string;
  genome: IGenome;
  region: string;
}

type Props = { link: AssemblyLink; onClose: () => void };

export default function OpenHostedAssembly({ link, onClose }: Props) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if ("error" in link) {
      setError(link.error);
      return;
    }
    const controller = new AbortController();
    setError("");
    readHostedAssembly(link.url, controller.signal).then(genome => {
      if (controller.signal.aborted) return;
      const region = interval(link.position ?? genome.defaultRegion, genome.chromosomes);
      if (!region) throw new Error("The requested position is outside this assembly. Check the chromosome and 1-based coordinates.");
      setPreview({ source: normalizeAssemblyUrl(link.url), genome, region });
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [link, attempt]);

  return <PanelDialog title="Open hosted assembly" width="34rem" onClose={() => { if (!saving) onClose(); }}>
    <div className="eg-assembly-builder eg-hosted-assembly">
      {preview ? <Review {...preview} onClose={onClose} saving={saving} setSaving={setSaving} /> : <>
        {error ? <p role="alert" className="ab-error">{error}</p> :
          <p role="status">Reading the assembly definition…</p>}
        <div className="ab-bottom">
          <a href="https://epgg.github.io/genomehub#export-from-browser" target="_blank" rel="noopener noreferrer">Hosting guide ↗</a>
          <div className="ab-actions">
            <button type="button" onClick={onClose}>Cancel</button>
            {error && "url" in link && <button className="ab-primary" type="button" onClick={() => setAttempt(a => a + 1)}>Retry</button>}
          </div>
        </div>
      </>}
    </div>
  </PanelDialog>;
}

function sameDefinition(local: IGenome, assembly: IGenome) {
  return isEqual({ ...local, customGenome: true }, { ...assembly, customGenome: true });
}

function checkId(assembly: IGenome, local: IGenome | undefined, reference: IGenome["publicFasta"]) {
  if (!isSiteAssemblyId(assembly.id)) {
    return "Use a unique ID starting with a letter or number. Use letters, digits, dots, hyphens and underscores only.";
  }
  if (hasSiteGenome(assembly.id)) {
    return "This ID belongs to the site catalog. Choose another ID to keep both assemblies.";
  }
  if (!local || sameDefinition(local, assembly)) return "";
  if (reference && !assembly.publicFasta && sameDefinition(local, { ...assembly, publicFasta: reference })) {
    return "This copy already has a public FASTA. Select the FASTA to reuse it or choose a new ID.";
  }
  return "This ID is already in use on this device. Choose another ID to keep both assemblies.";
}

function Review({ genome, source, region, saving, setSaving, onClose }: Preview & {
  saving: boolean; setSaving: (saving: boolean) => void; onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [id, setId] = useState(genome.id);
  const [connect, setConnect] = useState(false);
  const [error, setError] = useState("");
  const status = useAppSelector(selectCustomGenomesLoadStatus);
  const local = useAppSelector(state => isSiteAssemblyId(id) ? selectCustomGenomeById(state, id) : undefined);
  const { publicFasta, ...definition } = genome;
  const assembly = { ...definition, id, name: id, ...(connect && publicFasta ? { publicFasta } : {}) };
  const problem = checkId(assembly, local, publicFasta);
  const genes = genome.defaultTracks?.slice(1) ?? [];
  const hosts = new Set(genes.flatMap(g => [g.url, g.indexUrl, g.options.searchIndex]).map(url => new URL(url).host));

  async function open() {
    if (saving || problem || status !== "success") return;
    const active = beginSessionOpen(store.getState);
    setSaving(true);
    setError("");
    try {
      if (local) {
        // Recheck the saved copy in case another tab changed it during review.
        const installed = (await GenomeHubManager.getInstance().listCustomGenomes()).find(g => g.id === id);
        if (!installed || !sameDefinition(installed, assembly)) {
          dispatch(refreshLocalGenomes());
          throw new Error("The saved copy changed during review. Check the ID and try again.");
        }
      } else {
        await dispatch(createLocalGenome(assembly)).unwrap();
      }
      dispatch(addCustomCollection("My genomes"));
      dispatch(addGenomeToCollection({
        collectionName: "My genomes",
        genome: { name: id, logoUrl: "", assemblies: [], color: "white" },
        assemblyName: id,
      }));
      if (active()) {
        prepareTracks();
        dispatch(createSession({
          genome: { ...assembly, customGenome: true }, title: id, viewRegion: region as GenomeCoordinate,
        }));
      }
      onClose();
    } catch (e) {
      setError((e as Error)?.message || "Could not open this assembly. Check the storage settings for this site.");
      setSaving(false);
    }
  }

  return <>
    <div className="ab-summary">
      <div>
        <strong>{genome.id}</strong>
        <p>{genome.chromosomes.length.toLocaleString()} {genome.chromosomes.length === 1 ? "sequence" : "sequences"} · {region}</p>
      </div>
    </div>
    <details className="eg-public-fasta-details">
      <summary>Assembly from {new URL(source).host}</summary>
      <p>{source}</p>
    </details>
    {!!genes.length && <details className="eg-public-fasta-details">
      <summary>{genes.length} searchable gene {genes.length === 1 ? "track" : "tracks"} from {[...hosts].join(", ")}</summary>
      {genes.map((gene, i) => <div key={i}>
        <strong>{gene.label}</strong>
        <p>{gene.url}</p><p>{gene.indexUrl}</p><p>{gene.options.searchIndex}</p>
      </div>)}
    </details>}
    <label>Assembly ID
      <input value={id} maxLength={128} disabled={saving} autoComplete="off" spellCheck={false}
        onChange={e => { setId(e.target.value); setError(""); }} />
    </label>
    {publicFasta && <PublicFastaChoice reference={publicFasta} checked={connect} disabled={saving}
      onChange={value => { setConnect(value); setError(""); }} label="Save and connect the public FASTA"
      hint="Use the linked reference to view and fetch DNA." />}
    {status === "failed" ? <div className="ab-error" role="alert">
      Allow browser storage to check your saved assemblies.{" "}
      <button type="button" onClick={() => dispatch(refreshLocalGenomes())}>Retry</button>
    </div> : (problem || error) ? <p className="ab-error" role="alert">{problem || error}</p> :
      <p className="eg-hosted-note">{local ? "Uses the matching copy in My genomes." : "Saves this assembly to My genomes on this device."}
        {!!genes.length && " Gene tracks load from the listed sources when you open it."}</p>}
    <div className="ab-actions">
      <button type="button" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="ab-primary" disabled={saving || !!problem || status !== "success"} onClick={open}>
        {saving ? "Opening…" : "Open assembly"}
      </button>
    </div>
  </>;
}
