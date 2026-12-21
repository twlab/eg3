import { useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import type { IGenome } from "wuepgg3-track";
import { isSiteAssemblyId } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { PublicFastaChoice } from "@/components/genome-hub/PublicFastaChoice";
import { suggestAssemblyId } from "@/components/genome-hub/assemblyBuilder";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import Button from "@/components/ui/button/Button";
import { fileSize } from "@/lib/fileSize";
import { MAX_PROJECT_BYTES, MAX_PROJECT_TRACKS } from "@/lib/genomeProject/limits";
import { interval, openingRegion, projectTrack } from "@/lib/genomeProject/model";
import useProjectJob from "@/lib/genomeProject/useProjectJob";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, type BrowserSession } from "@/lib/redux/slices/browserSlice";
import { savedPublicFasta } from "@/lib/savedPublicFasta";
import { matchesCustomGenome } from "@/lib/sessionOpen";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import "./TrackImport.css";
import "./SaveGenomeProject.css";

export default function SaveGenomeProject() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const genome = useCurrentGenome();
  if (!session?.customGenome) return <p className="eg-import">Open a custom genome to save a project.</p>;
  if (!genome) return <p className="eg-import" role="status">Loading genome…</p>;
  if (!matchesCustomGenome(genome, session.chromosomes)) {
    return <p className="eg-import" role="alert">This assembly has changed. Open the matching genome before saving a project.</p>;
  }
  return <ProjectForm key={session.id} session={session} genome={genome} />;
}

function ProjectForm({ session, genome }: { session: BrowserSession; genome: IGenome }) {
  const { push } = useNavigation();
  const job = useProjectJob();
  const [excluded, setExcluded] = useState(new Set<string | number>());
  const [saved, setSaved] = useState("");
  const [includeFasta, setIncludeFasta] = useState(true);
  // A replacement or a signed link attached in this session is never exported.
  const publicFasta = savedPublicFasta(genome.publicFasta);
  const needsId = !isSiteAssemblyId(genome.id);
  const [id, setId] = useState(() => needsId ? suggestAssemblyId(genome.id) : genome.id);
  const tracks = session.tracks.flatMap(t => {
    const track = projectTrack(t, genome);
    return track ? [{ id: t.id, track, bytes: track.files.reduce((sum, file) => sum + file.size, 0) }] : [];
  });
  const selected = tracks.filter(t => !excluded.has(t.id));
  const bytes = selected.reduce((sum, t) => sum + t.bytes, 0);
  const other = session.tracks.filter(t => t.type !== "ruler").length - tracks.length;
  const current = !session.selectedRegionSet && interval(sessionRegionLabel(sessionPosition(session)), genome.chromosomes);
  const region = current || openingRegion(genome);
  const limit = selected.length > MAX_PROJECT_TRACKS || bytes > MAX_PROJECT_BYTES;
  const busy = !!job.status;

  function change(next: Set<string | number>) {
    job.cancel();
    setSaved("");
    setExcluded(next);
  }

  function download() {
    setSaved("");
    const { name, chromosomes, cytobands } = genome;
    job.run({ project: {
      genome: {
        id, name, chromosomes, cytobands, defaultRegion: openingRegion(genome),
        ...(includeFasta && publicFasta && { publicFasta }),
      },
      region, tracks: selected.map(t => t.track),
    } }, result => {
      if (!("archive" in result)) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(result.archive);
      link.download = id + ".eg3.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setSaved(link.download);
    });
  }

  return <section className="eg-import eg-project" aria-label="Save genome project">
    <div>
      <h3>{genome.id} <span className="eg-import-hint">· {genome.chromosomes.length.toLocaleString()} {genome.chromosomes.length === 1 ? "sequence" : "sequences"}</span></h3>
      <p className="eg-import-hint">Opens at <strong>{region}</strong>{!current && " (assembly default)"}</p>
    </div>
    {tracks.length ? <>
      {needsId && <label className="eg-import-field">
        <span>Project assembly ID</span>
        <input maxLength={128} value={id} disabled={busy} spellCheck={false}
          onChange={e => { setId(e.target.value); change(excluded); }} aria-invalid={!isSiteAssemblyId(id)} />
        <span className="eg-import-hint">Choose a filename-safe ID for the ZIP. The local assembly keeps its original ID.</span>
        {!isSiteAssemblyId(id) && <span role="alert" className="eg-import-error">Start with a letter or number. Use only letters, numbers, dots, hyphens and underscores. Avoid reserved names.</span>}
      </label>}
      <fieldset disabled={busy}>
        <div className="eg-project-heading">
          <h4>Searchable gene tracks · {selected.length} of {tracks.length}</h4>
          {tracks.length > 1 && <button type="button" className="eg-import-link"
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
      </fieldset>
      {publicFasta && <PublicFastaChoice reference={publicFasta} checked={includeFasta} disabled={busy}
        label="Include public FASTA links in the ZIP"
        hint="Anyone with the ZIP can see these saved links. Temporary references stay in this session."
        onChange={checked => { setIncludeFasta(checked); setSaved(""); }} />}
      <p className="eg-import-hint">The ZIP includes chromosome sizes, local gene data and both indexes. DNA sequence, remote tracks and session settings stay out of the ZIP.
        {other > 0 && " " + other + (other === 1 ? " other track is" : " other tracks are") + " excluded."}</p>
      {(limit || job.error) && <p role="alert" className="eg-import-error">{job.error || "Choose up to 100 tracks and 256 MiB of files per project."}</p>}
      {saved && <p role="status">Keep <strong>{saved}</strong> to restore these files after a reload. Go to Add custom genome → Open project.</p>}
      <div className="eg-import-actions">
        {busy && <><span role="status">{job.status}</span><button type="button" className="eg-import-link" onClick={job.cancel}>Cancel</button></>}
        <Button backgroundColor="tint" leftIcon={<ArrowDownTrayIcon width={16} aria-hidden />}
          disabled={busy || limit || !selected.length || !isSiteAssemblyId(id)} onClick={download}>Download project ZIP</Button>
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
