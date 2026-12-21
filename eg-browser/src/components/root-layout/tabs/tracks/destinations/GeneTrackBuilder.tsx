import { useMemo, useState } from "react";
import { ArrowDownTrayIcon, CheckCircleIcon, PlusIcon } from "@heroicons/react/24/outline";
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
  const [trackId, setTrackId] = useState<string | number>("");
  const added = session.tracks.some(t => t.id === trackId);

  function reset(input?: File) {
    choose(input);
    setTrackId("");
  }

  function add() {
    if (!result || result.issue || !genome || added || !label.trim()) return;
    const track = annotationTrack(result, label, session.customGenome && genome.name || session.genomeId);
    dispatch(updateCurrentSession({ tracks: [...session.tracks, track] }));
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
        <label className="eg-import-field">
          <span>Track label</span>
          <input value={label} disabled={added} maxLength={120} onChange={e => setLabel(e.target.value)} />
        </label>
        {error && <p role="alert" className="eg-import-error">{error}</p>}
        {result?.warnings.map(warning => <p key={warning} className="eg-import-hint">{warning}</p>)}
        {result?.issue && <p role="alert" className="eg-import-error">{result.issue} You can still download all files.</p>}
        {added && result && <p role="status" className="eg-gene-added">
          Track added. Click the coordinates in the top bar, choose <strong>{label.trim()}</strong> if you have multiple sources and search for <strong>{result.preview.symbol}</strong>.
          {session.customGenome && <><br /><button type="button" className="eg-import-link" onClick={() => push({ path: "save-genome-project" })}>Save Genome Project</button> to keep this track with your assembly.</>}
        </p>}
      </>}
      <div className="eg-import-actions">
        {result ? <>
          <Button outlined onClick={() => downloadAnnotation(result.archive)} leftIcon={<ArrowDownTrayIcon width={16} aria-hidden />}>Download ZIP</Button>
          <Button backgroundColor="tint" onClick={add} disabled={!!result.issue || !genome || !label.trim() || added}
            leftIcon={added ? <CheckCircleIcon width={16} aria-hidden /> : <PlusIcon width={16} aria-hidden />}>
            {added ? "Added" : "Add to browser"}
          </Button>
        </> : <>
          {progress && <p role="status">{progress}</p>}
          <Button backgroundColor="tint" onClick={() => file && genome && build(file, genome.chromosomes)} disabled={!file || !genome || !!progress}>
            {progress ? "Building…" : "Build track"}
          </Button>
        </>}
      </div>
      <p className="eg-import-hint">{result
        ? "Keep the ZIP to reopen the track after a refresh. Extract it and select all three files in Local Tracks → refBed."
        : "The ZIP includes the refBed track, a Tabix index and a name index for gene symbols and IDs."}</p>
    </section>
  );
}
