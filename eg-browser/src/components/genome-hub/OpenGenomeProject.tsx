import { copyOnly } from "@/lib/rememberedFiles/storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import { ArrowUpTrayIcon, CheckCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { GenomeHubManager, TrackModel, type GenomeCoordinate } from "wuepgg3-track";
import { isSiteAssemblyId } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import type { Example } from "@/lib/genomeProject/examples";
import type { Project } from "@/lib/genomeProject/model";
import { samePublicFasta, savedPublicFasta } from "@/lib/savedPublicFasta";
import useProjectJob from "@/lib/genomeProject/useProjectJob";
import { useFastaJob, type FastaReader } from "@/lib/fastaReader";
import { localFastaSize } from "@/lib/fastaBytes";
import { fileSize } from "@/lib/fileSize";
import { useLocalReference } from "@/lib/localReferences";
import { selectCurrentSession } from "@/lib/sessionPosition";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { createSession } from "@/lib/redux/slices/browserSlice";
import { genomeLabel, selectCustomGenomes } from "@/lib/redux/slices/genomeHubSlice";
import { addCustomCollection, addGenomeToCollection } from "@/lib/redux/slices/settingsSlice";
import { createLocalGenome } from "@/lib/redux/thunk/genome-hub";
import { beginSessionOpen, matchesCustomGenome } from "@/lib/sessionOpen";
import { prepareTracks } from "../genome-view/TrackRenderer";
import { PublicFastaChoice } from "./PublicFastaChoice";
import "./assemblyBuilder.css";

type Props = { collection: string } & (
  | { example: Example; onCancel: () => void }
  | { example?: undefined; onCancel?: undefined }
);

export default function OpenGenomeProject({ collection, example, onCancel }: Props) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const existing = useAppSelector(selectCustomGenomes);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { run, cancel, status, error: jobError } = useProjectJob();
  const fasta = useFastaJob();
  const { setReference } = useLocalReference();
  const [project, setProject] = useState<Project>();
  const [filename, setFilename] = useState("");
  const [id, setId] = useState("");
  const [connectFasta, setConnectFasta] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const local = existing.find(g => g.id === id);
  const installedFasta = savedPublicFasta(local?.publicFasta);
  const problem = !isSiteAssemblyId(id)
    ? "Use an ID starting with a letter or number. Only letters, numbers, dots, hyphens and underscores are allowed. Avoid reserved names such as “index”."
    : local && project && !matchesCustomGenome(local, project.genome.chromosomes)
      ? "This ID belongs to a different assembly on this device. Choose another ID to keep both."
      : "";

  const read = useCallback((source: File | Example) => {
    setError("");
    setFilename("id" in source ? source.id + ".eg3.zip" : source.name);
    setConnectFasta(false);
    run("id" in source ? { example: source.id } : { file: source }, result => {
      if ("project" in result) {
        setId(result.project.genome.id);
        setProject(result.project);
      }
    });
  }, [run]);

  useEffect(() => {
    if (example) read(example);
  }, [example, read]);

  async function open({ genome, tracks, region, reference }: Project) {
    if (saving || problem) return;
    const active = beginSessionOpen(store.getState);
    let reader: FastaReader | undefined;
    setSaving(true);
    setError("");
    try {
      // A portable URL requires this recipient's permission. Reusing an ID
      // always keeps the installed assembly and its existing preferences.
      const { publicFasta, ...definition } = genome;
      const assembly = local ?? {
        ...definition, id, name: genome.name === genome.id ? id : genome.name,
        ...(connectFasta && publicFasta && { publicFasta }),
      };
      for (const track of tracks) track.files.forEach(copyOnly);
      const genes = tracks.map(({ label, options, flip, files }) => new TrackModel({
        type: "refbed", name: files[0].name, url: "", label, options: { ...options, label },
        flip, files, fileObj: files[0], metadata: { genome: assembly.name || id },
      }));
      // Attach only to the new session. A matching, already installed
      // assembly keeps its saved reference, even if the ZIP carries DNA.
      if (reference) {
        copyOnly(reference.fasta);
        copyOnly(reference.index);
        if (reference.gzi) copyOnly(reference.gzi);
        reader = await fasta.open(reference, assembly.chromosomes);
        if (!reader || !mounted.current || !active()) return;
      }
      if (local) {
        // Another tab may have replaced the local definition during review.
        const all = await GenomeHubManager.getInstance().listCustomGenomes();
        const installed = all.find(g => g.id === id);
        if (!installed || !matchesCustomGenome(installed, genome.chromosomes) ||
            installed.twoBitURL !== local.twoBitURL ||
            !samePublicFasta(savedPublicFasta(installed.publicFasta), installedFasta)) {
          throw new Error("This local assembly changed. Reload the genome picker or choose a new ID.");
        }
      } else {
        await dispatch(createLocalGenome(assembly)).unwrap();
      }
      dispatch(addCustomCollection(collection));
      dispatch(addGenomeToCollection({
        collectionName: collection,
        genome: { name: genomeLabel(assembly), logoUrl: "", assemblies: [], color: "white" },
        assemblyName: id,
      }));
      if (mounted.current && active()) {
        prepareTracks();
        dispatch(createSession({
          genome: { ...assembly, customGenome: true },
          title: id + " project", viewRegion: region as GenomeCoordinate,
          additionalTracks: [new TrackModel({ type: "ruler", name: "Ruler" }), ...genes],
        }));
        const session = selectCurrentSession(store.getState());
        if (reader && session) {
          setReference(session, reader);
          reader = undefined;
        }
      }
    } catch (e) {
      setError((e as { message?: string })?.message ?? "Could not open this project.");
    } finally {
      reader?.dispose();
      setSaving(false);
    }
  }

  if (example && !project) {
    return <section className="eg-assembly-builder" aria-label="Open genome project">
      {jobError ? <>
        <div role="alert" className="ab-error">{jobError}</div>
        <p>You can also open a saved ZIP from Add custom genome → Open project.</p>
      </> : <p role="status">{status || "Loading example…"}</p>}
      <div className="ab-actions mt-3">
        <button type="button" onClick={onCancel}>Cancel</button>
        {jobError && <button type="button" className="ab-primary" onClick={() => read(example)}>Retry</button>}
      </div>
    </section>;
  }

  return <section className="eg-assembly-builder" aria-label="Open genome project">
    {project ? <>
      <div className="ab-summary" role="status">
        <CheckCircleIcon aria-hidden />
        <div>
          <strong>{filename}</strong>
          <p>{project.genome.chromosomes.length.toLocaleString()} {project.genome.chromosomes.length === 1 ? "sequence" : "sequences"} · Opens at {project.region}</p>
        </div>
        {!example && <button type="button" aria-label="Change project" title="Change project" disabled={saving}
          onClick={() => { setProject(undefined); setError(""); }}><XMarkIcon /></button>}
      </div>
      <fieldset disabled={saving}>
        <label>Assembly ID
          <input maxLength={128} value={id} spellCheck={false} aria-invalid={!!problem}
            onChange={e => { setId(e.target.value); setConnectFasta(false); setError(""); }} />
        </label>
        {problem ? <div className="ab-error" role="alert">{problem}</div> : local
          ? <p>This assembly is already on this device. A new session will use it without replacing it.</p>
          : <p>This assembly will be saved in <strong>{collection}</strong> on this device.</p>}
        {!problem && project.reference && <div className="ab-summary ab-dna">
          <CheckCircleIcon aria-hidden />
          <div>
            <strong>DNA included · {project.reference.gzi ? "BGZF FASTA" : "FASTA"} · {fileSize(localFastaSize(project.reference))} with indexes</strong>
            <p>Opens from the ZIP for this session.{(installedFasta || local?.twoBitURL) &&
              " Your saved reference stays unchanged and will reconnect on refresh."}</p>
          </div>
        </div>}
        {!problem && !project.reference && local && installedFasta && <PublicFastaChoice reference={installedFasta}
          label="Use the public FASTA saved on this device"
          hint="Opening this assembly connects to its saved reference. Enter a new ID to open offline."
          disabled checked onChange={() => {}} />}
        {!problem && !project.reference && local?.twoBitURL && !installedFasta &&
          <p>This assembly uses its saved 2bit reference. Enter a new ID to open offline.</p>}
        {!problem && project.genome.publicFasta && !samePublicFasta(project.genome.publicFasta, installedFasta) &&
          <PublicFastaChoice reference={project.genome.publicFasta}
            label={local ? "Public FASTA in this ZIP" : "Save and connect the public FASTA"}
            hint={local ? "Enter a new ID to use the FASTA links in this ZIP."
              : "Connect when you open this assembly. Leave unchecked to open offline without saving these links."}
            checked={!local && connectFasta} onChange={setConnectFasta} disabled={!!local || saving} />}
        <h2>Searchable gene tracks · {project.tracks.length}</h2>
        <ul className="ab-project-tracks">
          {project.tracks.map(t => <li key={t.files[0].name}><CheckCircleIcon aria-hidden />{t.label}</li>)}
        </ul>
      </fieldset>
      <div className="ab-bottom">
        {example
          ? <p>After opening, click the coordinates and search for <strong>{example.geneId}</strong> ({example.gene}). Choose this example again to restore its DNA and tracks.</p>
          : <p>Keep the ZIP to reopen {project.reference ? "the DNA and tracks" : "the tracks"} after a refresh. To reopen automatically in this session, use Tracks → Remember Local Files.</p>}
        <div className="ab-actions">
          {fasta.busy && <button type="button" onClick={fasta.cancel}>Cancel</button>}
          <button type="button" className="ab-primary" disabled={saving || !!problem} onClick={() => void open(project)}>
            {fasta.busy ? "Connecting DNA…" : saving ? "Opening…" : "Open project"}
          </button>
        </div>
      </div>
    </> : <>
      <h2>Open an assembly with its gene tracks</h2>
      <p>Use the ZIP from Tracks → Save Genome Project. If it includes DNA, the reference opens offline too.</p>
      {status ? <div className="ab-bottom">
        <p role="status">{status}</p>
        <button type="button" onClick={cancel}>Cancel</button>
      </div> : <>
        <input hidden type="file" ref={input} aria-label="Choose project ZIP" accept=".zip,application/zip"
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) read(file);
            event.target.value = "";
          }} />
        <button type="button" className="ab-drop" data-dragging={dragging}
          onClick={() => input.current?.click()}
          onDragOver={event => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            if (event.dataTransfer.files.length !== 1) return setError("Choose one genome project ZIP.");
            read(event.dataTransfer.files[0]);
          }}>
          <ArrowUpTrayIcon aria-hidden />
          <strong>Choose project ZIP or drop it here</strong>
          <span>.eg3.zip · Up to 256 MiB of files</span>
        </button>
      </>}
    </>}
    {(jobError || error) && <div role="alert" className="ab-error">{error || jobError}</div>}
  </section>;
}
