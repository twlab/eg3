import { useId, useMemo, useState } from "react";
import { ArrowDownTrayIcon, ArrowsRightLeftIcon, CheckCircleIcon, PlusIcon } from "@heroicons/react/24/outline";
import GeneStructure from "wuepgg3-track/src/components/GenomeView/genomeNavigator/GeneStructure";
import { refBedGene } from "wuepgg3-track/src/geneSearch/refBed";
import { TrackFileInput } from "@/components/ui/input/FileInput";
import { useNavigation } from "@/components/core-navigation/NavigationStack";
import Button from "@/components/ui/button/Button";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { selectDarkTheme } from "@/lib/redux/slices/settingsSlice";
import { fileSize } from "@/lib/fileSize";
import { exampleAnnotation } from "@/lib/annotationBuilder/example";
import type { AnnotationResult } from "@/lib/annotationBuilder/build";
import { annotationTrack, downloadAnnotation, useAnnotationBuilder } from "@/lib/annotationBuilder/useAnnotationBuilder";
import { replaceableGenes, replaceGeneTrack } from "@/lib/annotationBuilder/replacement";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import "./TrackImport.css";
import "./GeneTrackBuilder.css";

function Preview({ result }: { result: AnnotationResult }) {
  const dark = useAppSelector(selectDarkTheme);
  const { symbol, transcript, chrom, strand, start, end, line } = result.preview;
  const gene = refBedGene(line.split("\t"), chrom, start, end);
  return (
    <div className="eg-gene-preview">
      <div className="eg-gene-counts">
        <CheckCircleIcon width={18} aria-hidden />
        <strong>{result.transcripts.toLocaleString()} {result.transcripts === 1 ? "transcript" : "transcripts"}</strong>
        <span>{result.loci.toLocaleString()} {result.loci === 1 ? "locus" : "loci"}</span>
        <span>{result.sequences.toLocaleString()} {result.sequences === 1 ? "sequence" : "sequences"}</span>
      </div>
      <div className="eg-gene-model">
        <p><strong>{symbol}</strong> <span className="eg-import-hint">{transcript}</span></p>
        <GeneStructure gene={gene} start={start} end={end} dark={dark} />
        <p className="eg-import-hint">{chrom}:{(start + 1).toLocaleString("en-US")}–{end.toLocaleString("en-US")} ({strand})</p>
      </div>
    </div>
  );
}

export default function GeneTrackBuilder() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  return session ? <BuilderForm key={session.id} /> : null;
}

function BuilderForm() {
  const { push } = useNavigation();
  const session = useAppSelector(selectCurrentSession)!;
  const dispatch = useAppDispatch();
  const genome = useCurrentGenome();
  const example = useMemo(() => genome && exampleAnnotation(genome.chromosomes), [genome]);
  const { file, label, setLabel, progress, result, error, choose, build } = useAnnotationBuilder();
  const memory = useRememberedFiles();
  const destination = useId();
  const [trackId, setTrackId] = useState<string | number>();
  const added = trackId != null && session.tracks.some(t => t.id === trackId);
  const [replacement, setReplacement] = useState<{ key: string; label: string }>();
  const targets = useMemo(() => result && !result.issue && genome && !added
    ? replaceableGenes(session.tracks, genome) : [], [result, genome, added, session.tracks]);
  const target = targets.find(item => item.key === replacement?.key);
  const missing = replacement && !target && !added;
  const trackLabel = replacement?.label ?? label;

  function reset(input?: File) {
    choose(input);
    setTrackId(undefined);
    setReplacement(undefined);
  }

  function add() {
    if (!result || result.issue || !genome || added || missing || !trackLabel.trim()) return;
    const track = annotationTrack(result, trackLabel, session.customGenome && genome.name || session.genomeId);
    const tracks = target ? replaceGeneTrack(session.tracks, target.index, track) : [...session.tracks, track];
    dispatch(updateCurrentSession({ tracks }));
    setTrackId(track.id);
  }

  return (
    <section className="eg-import eg-gene-builder" aria-label="Build a searchable gene track">
      <div>
        <h3>Searchable gene annotation</h3>
        <p className="eg-import-hint">Convert GTF or GFF3 for <strong>{session.genomeId}</strong>. Files stay in this browser.</p>
      </div>
      {!file ? <>
        <TrackFileInput mode="file" label="Choose an annotation or drop it here"
          hint=".gtf, .gff3 or .gff · Plain text or gzip" onFilesChange={files => reset(files[0])} />
        <div className="eg-gene-links">
          {example && <button className="eg-import-link" type="button" onClick={() => reset(example)}>Try an example</button>}
          <a className="eg-import-link" href="https://epgg.github.io/tracks/searchable-refbed#builder" target="_blank" rel="noopener noreferrer">refBed guide ↗</a>
        </div>
      </> : <>
        <div className="eg-gene-file">
          <span><strong>{file.name}</strong><br />
            <span className="eg-import-hint">{result && result.format + " · "}{fileSize(file.size)}</span>
          </span>
          <button type="button" className="eg-import-link" onClick={() => reset()}>{progress ? "Cancel" : "Change file"}</button>
        </div>
        {result && <Preview result={result} />}
        {(targets.length > 0 || missing) && <div className="eg-import-field">
          <label htmlFor={destination}>Track destination</label>
          <select id={destination} value={replacement?.key ?? ""}
            onChange={e => setReplacement(targets.find(item => item.key === e.target.value))}>
            <option value="">Add as a new track</option>
            {missing && <option disabled value={replacement.key}>Track unavailable</option>}
            {targets.map(({ key, index, label }) =>
              <option key={key} value={key}>Replace #{index + 1} · {label}</option>)}
          </select>
          {missing ? <p role="alert" className="eg-import-error">Choose another track or add a new one.</p>
            : target && <p className="eg-import-hint">Replace the data and indexes in this session. The track keeps its position and display settings. You can undo this change.</p>}
        </div>}
        <label className="eg-import-field">
          <span>Track label</span>
          <input value={trackLabel} disabled={added} maxLength={120} onChange={e => replacement
            ? setReplacement({ ...replacement, label: e.target.value }) : setLabel(e.target.value)} />
        </label>
        {error && <p role="alert" className="eg-import-error">{error}</p>}
        {result?.warnings.map(warning => <p key={warning} className="eg-import-hint">{warning}</p>)}
        {result?.issue && <p role="alert" className="eg-import-error">{result.issue} You can still download all files.</p>}
        {added && result && <p role="status" className="eg-gene-added">
          {replacement ? "Track replaced." : "Track added."} Click the coordinates in the top bar, choose <strong>{trackLabel.trim()}</strong> if you have multiple sources and search for <strong>{result.preview.symbol}</strong>.
          {replacement && memory.enabled && <><br />To reopen after refresh, select the new track in{" "}
            <button type="button" className="eg-import-link" onClick={() => push({ path: "remember-local-files" })}>Remember Local Files</button>.
            Uncheck the old copy if it is still listed.</>}
          {session.customGenome && <><br /><button type="button" className="eg-import-link" onClick={() => push({ path: "save-genome-project" })}>Save Genome Project</button> to keep this track with your assembly.</>}
        </p>}
      </>}
      <div className="eg-import-actions">
        {result ? <>
          <Button outlined onClick={() => downloadAnnotation(result.archive)} leftIcon={<ArrowDownTrayIcon width={16} aria-hidden />}>Download ZIP</Button>
          <Button backgroundColor="tint" onClick={add} disabled={!!result.issue || !genome || !trackLabel.trim() || added || !!missing}
            leftIcon={added ? <CheckCircleIcon width={16} aria-hidden /> : replacement
              ? <ArrowsRightLeftIcon width={16} aria-hidden /> : <PlusIcon width={16} aria-hidden />}>
            {replacement ? added ? "Replaced" : "Replace track" : added ? "Added" : "Add to browser"}
          </Button>
        </> : <>
          {progress && <p role="status">{progress}</p>}
          <Button backgroundColor="tint" onClick={() => file && genome && build(file, genome.chromosomes)} disabled={!file || !genome || !!progress}>
            {progress ? "Building…" : "Build track"}
          </Button>
        </>}
      </div>
      <p className="eg-import-hint">{result
        ? "Keep the ZIP as a backup. After a refresh, use Choose files on the track and select all three extracted files."
        : "The ZIP includes the refBed track, a Tabix index and a name index for gene symbols and IDs."}</p>
    </section>
  );
}
