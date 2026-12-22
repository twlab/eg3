import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "react-redux";
import { ArrowDownTrayIcon, ArrowUpTrayIcon, CheckCircleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import type { IGenome } from "wuepgg3-track";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { createSession } from "@/lib/redux/slices/browserSlice";
import { selectCustomGenomes } from "@/lib/redux/slices/genomeHubSlice";
import { addCustomCollection, addGenomeToCollection } from "@/lib/redux/slices/settingsSlice";
import { createLocalGenome } from "@/lib/redux/thunk/genome-hub";
import { projectFasta, useFastaJob, type FastaReader } from "@/lib/fastaReader";
import type { AssemblyInput, ParsedAssembly } from "@/lib/fasta.worker";
import { FastaScan, FastaIndexDownload } from "./FastaIndexControls";
import { fastaFiles, type ReferenceInput } from "@/lib/fastaBytes";
import { savedPublicFasta } from "@/lib/savedPublicFasta";
import { PublicFastaChoice } from "./PublicFastaChoice";
import { RemoteFastaForm } from "./RemoteFastaForm";
import { useLocalReference } from "@/lib/localReferences";
import { beginSessionOpen } from "@/lib/sessionOpen";
import { prepareTracks } from "../genome-view/TrackRenderer";
import { downloadGenome } from "./downloadGenome";
import AssemblyAnnotation from "./AssemblyAnnotation";
import { annotationTrack, downloadAnnotation, useAnnotationBuilder } from "@/lib/annotationBuilder/useAnnotationBuilder";
import { assemblyFiles, buildAssembly, suggestAssemblyId } from "./assemblyBuilder";
import { canLink, copyOnly, forgetGroups, writeGroups } from "@/lib/rememberedFiles/storage";
import { assemblyCopies, assemblyCopyChoice } from "@/lib/rememberedFiles/copies";
import { sessionKey } from "@/lib/rememberedFiles/tracks";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { fileSize } from "@/lib/fileSize";
import demoFasta from "../../../../docs/static/downloads/local/example.fa?raw";
import demoGenes from "../../../../docs/static/downloads/local/example.gff3?raw";
import "./assemblyBuilder.css";

type Source = ParsedAssembly & { filename: string };
const sample = "chr1\t248956422\nchr2\t242193529\nchr3\t198295559";
const bp = (length: number) => length.toLocaleString("en-US") + " bp";

export default function AssemblyBuilderForm({ collection }: { collection: string }) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const existing = useAppSelector(selectCustomGenomes);
  const input = useRef<HTMLInputElement>(null);
  const { setReference } = useLocalReference();
  const job = useFastaJob();
  const genes = useAnnotationBuilder();
  const annotation = genes.result?.issue ? undefined : genes.result;
  const genesReady = !genes.file || (!!annotation && !!genes.label.trim());
  const [urlForm, setUrlForm] = useState(false);
  const [remember, setRemember] = useState(false);
  const [reference, setInputReference] = useState<ReferenceInput>();
  const { enabled: canRemember } = useRememberedFiles();
  // Consent belongs to this specific pair of inputs, including a replacement
  // with the very same filename. Do not retain File objects in the choice.
  const choice = useMemo(() => assemblyCopyChoice(reference, annotation?.files), [reference, annotation]);
  const [consent, setConsent] = useState<typeof choice>();
  const keepFiles = canRemember && consent === choice && choice.bytes > 0;
  const sequenceInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const [source, setSource] = useState<Source>();
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState("");
  const [id, setId] = useState("");
  const [chrom, setChrom] = useState("");
  const [start, setStart] = useState("1");
  const [end, setEnd] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function selectSequence(name: string, length: number) {
    setChrom(name);
    setStart("1");
    setEnd(String(Math.min(100000, length)));
    setError("");
  }

  function chooseFiles(files: FileList | File[]) {
    if (!files.length) return;
    try {
      const { data, reference, annotation } = assemblyFiles(Array.from(files));
      return load(data, data.name, reference, annotation);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Check the selected files.");
    }
  }

  async function load(data: AssemblyInput, label: string, input?: ReferenceInput, annotation?: File) {
    setError("");
    try {
      const parsed = await job.parse(data, !input);
      if (!parsed || !mounted.current) return;
      if (input && parsed.format !== "fai") throw new Error("Choose a five-column FASTA index with the sequence file.");
      setSource({ ...parsed, filename: label });
      if (annotation) genes.choose(annotation, parsed.chromosomes);
      setInputReference(parsed.generatedIndex && data instanceof File
        ? { fasta: data, index: copyOnly(parsed.generatedIndex) }
        : input);
      setRemember(false);
      setId(typeof data === "string" ? (data === sample ? "example" : "") :
        data instanceof File ? suggestAssemblyId(parsed.generatedIndex?.name ?? label) : "assembly");
      const first = parsed.chromosomes[0];
      selectSequence(first.name, first.length);
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "Unable to read this file.");
    }
  }

  const publicLink = reference && "url" in reference ? savedPublicFasta(reference) : undefined;
  const selected = source?.chromosomes.find(c => c.name === chrom);
  let genome: IGenome | undefined;
  let validation = "";
  if (source) {
    try {
      genome = buildAssembly(id, source.chromosomes, chrom, start, end);
      if (remember && publicLink) genome.publicFasta = publicLink;
    } catch (e) {
      validation = e instanceof Error ? e.message : "Check the assembly and opening region.";
    }
  }
  const duplicate = genome && existing.some(g => g.id === genome.id);
  if (duplicate) validation = "This assembly ID is already saved on this device. Choose a different ID.";

  async function save(assembly: IGenome) {
    if (!genesReady || saving) return;
    setSaving(true);
    setError("");
    const active = beginSessionOpen(store.getState);
    let reader: FastaReader | undefined;
    let stagedKey: string | undefined;
    try {
      if (reference) {
        reader = await job.open(reference, assembly.chromosomes, source?.indexText);
        if (!reader) return;
        if (source?.generatedIndex) reader.generatedIndex = source.generatedIndex;
      }
      if (!mounted.current || !active()) return;
      const additionalTracks = annotation && [
        ...(assembly.defaultTracks ?? []),
        annotationTrack(annotation, genes.label, assembly.name),
      ];
      const open = createSession({ genome: { ...assembly, customGenome: true }, additionalTracks });
      if (keepFiles) {
        // Finish the copies before opening. If storage is full, keep the
        // form intact so the user can retry or open without saving files.
        const key = sessionKey(open.payload);
        await writeGroups(key, assemblyCopies(choice, open.payload, projectFasta(reader)));
        stagedKey = key;
        if (!mounted.current || !active()) return;
      }
      await dispatch(createLocalGenome(assembly)).unwrap();
      dispatch(addCustomCollection(collection));
      dispatch(addGenomeToCollection({
        collectionName: collection,
        genome: { name: assembly.name, logoUrl: "", assemblies: [], color: "white" },
        assemblyName: assembly.id,
      }));
      if (mounted.current && active()) {
        prepareTracks();
        dispatch(open);
        stagedKey = undefined;
        if (reader) {
          setReference(open.payload, reader, assembly.publicFasta);
          reader = undefined;
        }
      }
    } catch (e) {
      setError((e as { message?: string })?.message ?? "Could not save this assembly.");
    } finally {
      reader?.dispose();
      if (stagedKey) {
        try { await forgetGroups([stagedKey]); }
        catch { setError("Could not remove the incomplete file copies. Check this site’s storage settings."); }
      }
      setSaving(false);
    }
  }

  const list = source?.chromosomes ?? [];
  const suggestions = [];
  if (list.length > 1000) {
    const query = chrom.toLowerCase();
    for (const sequence of list) {
      if (sequence.name.toLowerCase().includes(query)) suggestions.push(sequence);
      if (suggestions.length === 50) break;
    }
  }
  const downloadJson = <button type="button" disabled={!genome || saving}
    onClick={() => genome && downloadGenome(genome)}><ArrowDownTrayIcon />Download JSON</button>;
  return (
    <section className="eg-assembly-builder" aria-label="FASTA or sizes">
      {!source ? <>
        <h2>Choose a FASTA or chromosome sizes</h2>
        {!urlForm && !paste && <p>{job.progress
          ? "The browser scans a plain FASTA once on this device. Select its .fai with it to skip the scan."
          : "Add a GTF or GFF3 to open with searchable genes. Your files stay on this device."}</p>}
        {urlForm ? <RemoteFastaForm action="Read index" busy={job.busy}
          onCancel={() => { job.cancel(); setError(""); setUrlForm(false); }}
          onSubmit={urls => load(urls, "Remote FASTA index", urls)} />
        : job.progress ? <FastaScan progress={job.progress} cancel={job.cancel} />
        : job.busy ? <div className="ab-actions" role="status">Reading sizes…
          <button type="button" onClick={job.cancel}>Cancel</button>
        </div>
        : paste ? <div className="ab-paste">
          <textarea autoFocus rows={5} spellCheck={false} aria-label="Chromosome sizes or FASTA index"
            value={text} placeholder={sample} onChange={event => { setText(event.target.value); setError(""); }} />
          <div className="ab-actions">
            <button type="button" onClick={() => { setPaste(false); setError(""); }}>Choose file instead</button>
            <button className="ab-primary" type="button" disabled={!text.trim()} onClick={() => load(text, "Pasted sizes")}>Read sizes</button>
          </div>
        </div> : <>
          <input hidden ref={input} type="file" multiple aria-label="Choose chromosome sizes or FASTA index"
            onChange={event => {
              if (event.target.files) void chooseFiles(event.target.files);
              event.target.value = "";
            }} />
          <button type="button" className="ab-drop" data-dragging={dragging}
            onClick={() => input.current?.click()}
            onDragOver={event => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
              event.preventDefault();
              setDragging(false);
              void chooseFiles(event.dataTransfer.files);
            }}>
            <ArrowUpTrayIcon />
            <strong>Choose files or drop them here</strong>
            <span>Plain FASTA · Include its .fai to skip indexing · For BGZF, include .fai and .gzi</span>
            <span>Or start from chromosome sizes or a .fai alone</span>
          </button>
          <div className="ab-actions">
            <button type="button" onClick={() => { setError(""); setUrlForm(true); }}>From URL</button>
            <button type="button" onClick={() => { setError(""); setPaste(true); }}>Paste sizes</button>
            <button type="button" onClick={() => load(sample, "Three-chromosome example")}>Example sizes</button>
            <button type="button" onClick={() => chooseFiles([
              copyOnly(new File([demoFasta], "example.fa")), new File([demoGenes], "example.gff3"),
            ])}>Example FASTA + genes</button>
          </div>
        </>}
      </> : <>
        <fieldset disabled={saving} onChangeCapture={() => setError("")}>
          <div className="ab-inputs">
            <div className="ab-summary" role="status">
              <CheckCircleIcon />
              <div>
                <strong>{source.filename}</strong>
                <p>{source.generatedIndex ? "FASTA indexed" : source.format === "fai" ? "FASTA index" : "Chromosome sizes"} · {list.length.toLocaleString()} {list.length === 1 ? "sequence" : "sequences"} · {bp(source.total)}</p>
              </div>
              <button type="button" title="Change input" aria-label="Change input" disabled={saving}
                onClick={() => { genes.choose(); setSource(undefined); setInputReference(undefined); setError(""); }}><XMarkIcon /></button>
            </div>
            <AssemblyAnnotation job={genes} chromosomes={list} />
          </div>
          {(genes.error || genes.result?.issue) && <div className="ab-error" role="alert">
            {genes.error || genes.result?.issue} Change or remove the annotation to continue.
          </div>}
          {annotation?.warnings.map(warning => <p key={warning}>{warning}</p>)}
          {reference && "url" in reference ? (publicLink
            ? <PublicFastaChoice reference={publicLink} checked={remember} onChange={setRemember}
                label="Remember this public FASTA"
                hint="Reconnect when this genome opens and include the links in its JSON. Only choose this for files anyone can read." />
            : <p>This link is for this session only. Only public HTTPS or S3 links without credentials or query strings can be saved.</p>)
          : !source.generatedIndex && source.indexText && <div className="ab-reference">
            <div>
              <strong>{reference ? [reference.fasta.name, reference.gzi?.name].filter(Boolean).join(" · ") : "Reference DNA (optional)"}</strong>
              <p>{reference ? "Reference DNA for this session."
                : "Choose the matching FASTA to see bases. For BGZF, select the .gzi file with it."}</p>
            </div>
            <input type="file" multiple hidden ref={sequenceInput} aria-label="Choose reference FASTA"
              onChange={event => {
                const files = event.target.files;
                if (!files?.length) return;
                const local = fastaFiles(files);
                if (local && !local.index) {
                  setInputReference({ ...local, index: source.indexText! });
                  setError("");
                } else setError("Select the FASTA and, for BGZF, its .gzi file. The .fai is already loaded.");
                event.target.value = "";
              }} />
            <button type="button" onClick={() => sequenceInput.current?.click()}>{reference ? "Change FASTA" : "Choose FASTA"}</button>
            {reference && <button type="button" aria-label="Remove FASTA" title="Remove FASTA"
              onClick={() => { setInputReference(undefined); setError(""); }}><XMarkIcon /></button>}
          </div>}
          <div className="ab-inputs">
            <label>Assembly ID<input autoComplete="off" spellCheck={false} value={id}
              required onChange={event => setId(event.target.value)} placeholder="e.g. sample_v1" /></label>
            {annotation && <label className="ab-genes-row">Track label
              <input value={genes.label} maxLength={120} required onChange={e => genes.setLabel(e.target.value)} />
            </label>}
          </div>
          {annotation && !genes.label.trim() && <div className="ab-error" role="alert">Enter a track label.</div>}
          <div className="ab-region-title">
            <h2>Opening region</h2>
            {annotation && <button type="button" title="Set the opening region to the first matching transcript"
              onClick={() => {
                setChrom(annotation.previewChrom);
                setStart(String(annotation.preview.start + 1));
                setEnd(String(annotation.preview.end));
                setError("");
              }}>Start at {annotation.preview.symbol}</button>}
          </div>
          <div className="ab-region">
            <label>Chromosome
              {list.length <= 1000 ? <select value={chrom} onChange={event => {
                const sequence = list[event.target.selectedIndex];
                selectSequence(sequence.name, sequence.length);
              }}>{list.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
              : <input list="ab-sequences" value={chrom} onChange={event => {
                const name = event.target.value;
                const sequence = list.find(c => c.name === name);
                if (sequence) selectSequence(name, sequence.length);
                else setChrom(name);
              }} />}
            </label>
            {list.length > 1000 && <datalist id="ab-sequences">
              {suggestions
                .map(c => <option key={c.name} value={c.name} />)}
            </datalist>}
            <label>Start<input inputMode="numeric" value={start} onChange={event => setStart(event.target.value)} /></label>
            <label>End<input inputMode="numeric" value={end} onChange={event => setEnd(event.target.value)} /></label>
          </div>
          <p>{selected && <>{selected.name} spans {bp(selected.length)}. </>}Positions start at 1 and include both ends.</p>
          {canRemember && (!genes.file || annotation) && (choice.bytes > 0 || choice.excludedDna || choice.excludedGenes) &&
            <div className="ab-remember">
              {choice.bytes > 0 && <>
                <label>
                  <input type="checkbox" checked={keepFiles}
                    onChange={event => setConsent(event.target.checked ? choice : undefined)} />
                  Keep {choice.dna && choice.genes ? "DNA and genes" : choice.dna ? "DNA" : "genes"} after refresh
                  <span aria-hidden>· {fileSize(choice.bytes)}</span>
                </label>
                <p>Copies stay on this device. Anyone using this browser profile can reopen them. Nothing is uploaded.</p>
              </>}
              {(choice.excludedDna || choice.excludedGenes) && <p>
                {choice.excludedDna && "The local FASTA does not fit within the 256 MiB copy limit. "}
                {choice.excludedGenes && "The gene files exceed the 256 MiB copy limit. "}
                {choice.excludedDna && canLink()
                  ? "After opening, use Tracks → Remember Local Files → Link original for DNA."
                  : "Reconnect these files after refreshing."}
              </p>}
            </div>}
        </fieldset>
        {validation && id && <div className="ab-error" role="alert">{validation}</div>}
        {list.length >= 10000 && <p role="note">
          Assemblies with many contigs can fill the space for saved sessions.
          Download the JSON to keep a copy in case your view cannot be restored after a refresh.
        </p>}
        <div className="ab-bottom">
          {source.generatedIndex || annotation ? <details className="ab-downloads">
            <summary>Download individual files</summary>
            <p>JSON saves the assembly only.{annotation && " To include genes, open the assembly and choose Share → Save project ZIP."}</p>
            <div className="ab-actions">
              {downloadJson}
              {annotation && <button type="button" onClick={() => downloadAnnotation(annotation.archive)}>
                <ArrowDownTrayIcon aria-hidden />Track ZIP</button>}
            </div>
            {source.generatedIndex && <FastaIndexDownload index={source.generatedIndex} />}
          </details> : downloadJson}
          <div className="ab-actions">
            {job.busy && <button type="button" onClick={job.cancel}>Cancel</button>}
            <button type="button" className="ab-primary" disabled={!genome || duplicate || saving || !genesReady}
              onClick={() => genome && save(genome)}>{job.busy ? "Checking reference…" : saving ? keepFiles ? "Saving files…" : "Saving…" : "Save and open"}</button>
          </div>
        </div>
      </>}
      {error && <div role="alert" className="ab-error">{error}</div>}
    </section>
  );
}
