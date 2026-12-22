import { useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import type { IGenome } from "wuepgg3-track";
import { isSiteAssemblyId } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { PublicFastaChoice } from "@/components/genome-hub/PublicFastaChoice";
import { suggestAssemblyId } from "@/components/genome-hub/assemblyBuilder";
import { useNavigation, type NavigationComponentProps } from "@/components/core-navigation/NavigationStack";
import Button from "@/components/ui/button/Button";
import TabView from "@/components/ui/tab-view/TabView";
import { HubFields, HubResult } from "./GenomeHubExport";
import { hubProblem, hubFolder, type HubOptions } from "@/lib/genomeProject/hubOptions";
import { fileSize } from "@/lib/fileSize";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { useLocalReference } from "@/lib/localReferences";
import { projectFasta } from "@/lib/fastaReader";
import { localFastaSize, type LocalFastaFiles } from "@/lib/fastaBytes";
import { MAX_PROJECT_BYTES, MAX_PROJECT_TRACKS } from "@/lib/genomeProject/limits";
import { interval, openingRegion, projectTrack } from "@/lib/genomeProject/model";
import useProjectJob from "@/lib/genomeProject/useProjectJob";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, type BrowserSession } from "@/lib/redux/slices/browserSlice";
import { genomeLabel } from "@/lib/redux/slices/genomeHubSlice";
import { savedPublicFasta } from "@/lib/savedPublicFasta";
import { matchesCustomGenome } from "@/lib/sessionOpen";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import "./TrackImport.css";
import "./SaveGenomeProject.css";

export default function SaveGenomeProject({ params }: NavigationComponentProps) {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const genome = useCurrentGenome();
  const { reference } = useLocalReference(session);
  const local = projectFasta(reference?.source);
  if (!session?.customGenome) return <p className="eg-import">Open a custom genome to save a project.</p>;
  if (!genome) return <p className="eg-import" role="status">Loading genome…</p>;
  if (!matchesCustomGenome(genome, session.chromosomes)) {
    return <p className="eg-import" role="alert">This assembly has changed. Open the matching genome before saving a project.</p>;
  }
  // Reset consent and cancel any pending export if the attached file changes.
  const key = session.id + ":" + (local ? reference?.revision : "none");
  // Separate forms prevent a local ZIP's FASTA consent from carrying over to hosting.
  const props = { session, genome, local };
  return <TabView key={key} initialTab={params?.mode === "hub" ? "hub" : "project"} tabs={[
    { label: "Local project", value: "project", component: <ProjectForm key="local" {...props} hosted={false} /> },
    { label: "GenomeHub", value: "hub", component: <ProjectForm key="hub" {...props} hosted /> },
  ]} />;
}

type FormProps = { session: BrowserSession; genome: IGenome; local?: LocalFastaFiles; hosted: boolean };

function ProjectForm({ session, genome, local, hosted }: FormProps) {
  const { push } = useNavigation();
  const memory = useRememberedFiles();
  const job = useProjectJob();
  const [excluded, setExcluded] = useState(new Set<string | number>());
  const [saved, setSaved] = useState("");
  const publicFasta = savedPublicFasta(genome.publicFasta);
  const [mode, setMode] = useState<"none" | "public" | "local">(!hosted && publicFasta && !local ? "public" : "none");
  const needsId = !isSiteAssemblyId(genome.id);
  const [id, setId] = useState(() => needsId ? suggestAssemblyId(genome.id) : genome.id);
  const [hub, setHub] = useState<HubOptions>({ label: "My GenomeHub", species: genomeLabel(genome) || id, folder: "" });
  const problem = hosted ? hubProblem(id, hub) : "";
  const tracks = session.tracks.flatMap(t => {
    const track = projectTrack(t, genome);
    return track ? [{ id: t.id, track, bytes: track.files.reduce((sum, file) => sum + file.size, 0) }] : [];
  });
  const selected = tracks.filter(t => !excluded.has(t.id));
  const bytes = selected.reduce((sum, t) => sum + t.bytes, 0);
  const other = session.tracks.filter(t => t.type !== "ruler").length - tracks.length;
  const current = !session.selectedRegionSet && interval(sessionRegionLabel(sessionPosition(session)), genome.chromosomes);
  const region = current || openingRegion(genome);
  const referenceBytes = local ? localFastaSize(local) : 0;
  const tooLarge = bytes + referenceBytes >= MAX_PROJECT_BYTES;
  const includeLocal = mode === "local" && !!local;
  const limit = selected.length > MAX_PROJECT_TRACKS || bytes >= MAX_PROJECT_BYTES || (includeLocal && tooLarge);
  const busy = !!job.status;

  function change(next: Set<string | number>) {
    job.cancel();
    setSaved("");
    setExcluded(next);
  }

  function download() {
    if (busy || limit || problem) return;
    setSaved("");
    const { name, chromosomes, cytobands } = genome;
    job.run({ hub: hosted ? hub : undefined, project: {
      genome: {
        id, name, chromosomes, cytobands, defaultRegion: openingRegion(genome),
        ...(mode === "public" && publicFasta && { publicFasta }),
      },
      ...(includeLocal && { reference: local }),
      region, tracks: selected.map(t => t.track),
    } }, result => {
      if (!("archive" in result)) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(result.archive);
      link.download = id + (hosted ? ".genomehub.zip" : ".eg3.zip");
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setSaved(link.download);
    });
  }

  if (hosted && saved) {
    return <HubResult file={saved} folder={hubFolder(hub.folder)} id={id} edit={() => setSaved("")} />;
  }

  return <section className="eg-import eg-project" aria-label={hosted ? "Export GenomeHub" : "Save genome project"}>
    <div>
      <h3>{genome.id} <span className="eg-import-hint">· {genome.chromosomes.length.toLocaleString()} {genome.chromosomes.length === 1 ? "sequence" : "sequences"}</span></h3>
      <p className="eg-import-hint">Opens at <strong>{region}</strong>{!current && " (assembly default)"}</p>
    </div>
    {hosted || tracks.length ? <>
      {hosted ? <HubFields id={id} hub={hub} disabled={busy} problem={problem}
        onId={value => { setId(value); change(excluded); }}
        onChange={value => { setHub(value); change(excluded); }} /> : needsId && <label className="eg-import-field">
        <span>Project assembly ID</span>
        <input maxLength={128} value={id} disabled={busy} spellCheck={false}
          onChange={e => { setId(e.target.value); change(excluded); }} aria-invalid={!isSiteAssemblyId(id)} />
        <span className="eg-import-hint">Choose a filename-safe ID for the ZIP. The local assembly keeps its original ID.</span>
        {!isSiteAssemblyId(id) && <span role="alert" className="eg-import-error">Start with a letter or number. Use only letters, numbers, dots, hyphens and underscores. Avoid reserved names.</span>}
      </label>}
      {tracks.length > 0 ? <fieldset disabled={busy}>
        <div className="eg-project-heading">
          <h4>Searchable gene tracks · {selected.length} of {tracks.length}</h4>
          {(hosted || tracks.length > 1) && <button type="button" className="eg-import-link"
            onClick={() => change(selected.length === tracks.length ? new Set(tracks.map(t => t.id)) : new Set())}>
            {selected.length === tracks.length ? "Clear all" : "Select all"}
          </button>}
        </div>
        <div className="eg-project-list">
          {tracks.map(({ id, track, bytes }) => <label key={id}>
            <input type="checkbox" checked={!excluded.has(id)} onChange={event => {
              const next = new Set(excluded);
              if (event.target.checked) next.delete(id);
              else next.add(id);
              change(next);
            }} />
            <span>{track.label}</span>
            <span className="eg-import-hint">{fileSize(bytes)}</span>
          </label>)}
        </div>
      </fieldset> : <p className="eg-import-hint">This GenomeHub will open with a ruler. To include searchable genes, use{" "}
        <button type="button" className="eg-import-link" disabled={busy} onClick={() => push({ path: "build-gene-track" })}>Build Gene Track</button>
        {" "}or add a local refBed with both indexes.</p>}
      {local && <div className="eg-public-fasta-choice">
        <label>
          <input type="checkbox" checked={includeLocal} disabled={busy || (tooLarge && !includeLocal)}
            onChange={e => { setMode(e.target.checked ? "local" : "none"); change(excluded); }} />
          <span>Include local FASTA in the ZIP</span>
        </label>
        <p><strong>{local.fasta.name}</strong> · {fileSize(referenceBytes)} with {local.gzi ? ".fai and .gzi" : ".fai"}</p>
        <p>{referenceBytes >= MAX_PROJECT_BYTES
          ? hosted ? "For larger references, host the FASTA and its indexes separately and remember the public link in Apps → Fetch Sequence."
            : "This reference exceeds the 256 MiB project limit. Save the genes here and reconnect the FASTA separately." + (memory.enabled ? " To keep a local link, see Tracks → Remember Local Files." : "")
          : tooLarge
            ? "These files exceed the 256 MiB project limit. Save without DNA or choose fewer tracks."
            : "Anyone with this ZIP can read the full DNA sequence and FASTA headers."}</p>
      </div>}
      {publicFasta && <PublicFastaChoice reference={publicFasta} checked={mode === "public"} disabled={busy}
        label="Include public FASTA links in the ZIP"
        hint={hosted ? "The assembly will load these public links from the original host. The ZIP can include only one reference."
          : local ? "Choose the saved links or the local DNA. A project can include only one reference."
          : "Anyone with the ZIP can see these saved links. Temporary URLs stay in this session."}
        onChange={checked => { setMode(checked ? "public" : "none"); change(excluded); }} />}
      <p className="eg-import-hint">{hosted
        ? "The ZIP includes the catalog, the assembly and the selected files. Nothing is uploaded."
        : includeLocal
          ? "The ZIP includes chromosome sizes, local gene tracks, DNA and indexes for offline use."
          : "The ZIP includes chromosome sizes, local gene data and both indexes. DNA sequence stays on its original device or host."}
        {" "}Remote tracks and session settings stay out of the ZIP.
        {other > 0 && " " + other + (other === 1 ? " other track is" : " other tracks are") + " excluded."}</p>
      {(limit || job.error) && <p role="alert" className="eg-import-error">{job.error || "Choose up to 100 tracks and 256 MiB of files per project."}</p>}
      {saved && <p role="status">Keep <strong>{saved}</strong> to restore these files after a reload. Go to Add custom genome → Open project.</p>}
      <div className="eg-import-actions">
        {(local || hosted) && !busy && <span className="eg-import-hint">Data · {fileSize(bytes + (includeLocal ? referenceBytes : 0))} of 256 MiB</span>}
        {busy && <><span role="status">{job.status}</span><button type="button" className="eg-import-link" onClick={job.cancel}>Cancel</button></>}
        <Button backgroundColor="tint" leftIcon={<ArrowDownTrayIcon width={16} aria-hidden />}
          disabled={busy || limit || (hosted ? !!problem : !selected.length || !isSiteAssemblyId(id))} onClick={download}>
          {hosted ? "Download GenomeHub ZIP" : "Download project ZIP"}
        </Button>
      </div>
    </> : <>
      <p>Add a searchable gene track to this assembly. Use a GTF or GFF3 file, or open a local refBed file with its .tbi and .names.tsv.gz indexes.</p>
      <div className="eg-import-actions">
        <button type="button" className="eg-import-link" onClick={() => push({ path: "local-tracks" })}>Local Tracks</button>
        <Button backgroundColor="tint" onClick={() => push({ path: "build-gene-track" })}>Build Gene Track</Button>
      </div>
    </>}
  </section>;
}
