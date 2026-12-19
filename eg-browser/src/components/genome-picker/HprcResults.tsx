import { useEffect, useMemo, useState } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import type { ITrackModel, SpeciesInfo } from "wuepgg3-track";
import { readGenomeText } from "wuepgg3-track/src/genome-hub/catalog";
import { siteCatalog } from "@/lib/genomeCatalog";
import { parseHprcTracks, type HprcReference, type HprcTrack } from "@/lib/hprcTracks";
import "./hprc.css";

type Compare = (sample: string, reference: HprcReference, tracks: ITrackModel[]) => void;
type Opening = { id: string; comparison?: { sample: string } } | null;
type Props = {
  samples: SpeciesInfo[];
  selection: Opening;
  failed: Opening;
  onPick: (sample: SpeciesInfo, id: string) => void;
  onCompare?: Compare;
};

const pageSize = 10;
const assays = [
  ["genes", "CAT2 genes"],
  ["methylation-ont", "ONT methylation"],
  ["methylation-pacbio", "PacBio methylation"],
  ["expression", "Kinnex expression"],
  ["accessibility", "Fiber-seq accessibility"],
  ["hic", "Hi-C on reference"],
];

// Opening a comparison is the only action that needs the portal manifest.
let manifest: Promise<string> | undefined;
function loadManifest() {
  manifest ??= readGenomeText("https://epigenome.humanpangenome.org/data/tracks.tsv", "hprc")
    .catch(error => { manifest = undefined; throw error; });
  return manifest;
}

// Some portal rows precede the actual upload (e.g. HG002 CAT2). One public
// listing per expanded sample checks data and index files in parallel with
// the manifest. A blocked or truncated listing is not evidence of absence.
const published = new Map<string, Set<string>>();
async function sampleFiles(sample: string) {
  const cached = published.get(sample);
  if (cached) return cached;
  const prefix = "samples/" + sample + "/";
  const url = "https://hprc-epigenome.s3.us-east-2.amazonaws.com/?list-type=2&max-keys=200&prefix=";
  try {
    const text = await readGenomeText(url + encodeURIComponent(prefix), "hprc", AbortSignal.timeout(4000));
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (xml.documentElement.localName !== "ListBucketResult" ||
        xml.querySelector("Prefix")?.textContent !== prefix ||
        xml.querySelector("IsTruncated")?.textContent !== "false") return;
    const files = new Set<string>();
    xml.querySelectorAll("Contents").forEach(item => {
      const key = item.querySelector("Key")?.textContent;
      if (key?.startsWith(prefix) && Number(item.querySelector("Size")?.textContent) > 0) files.add(key);
    });
    published.set(sample, files);
    return files;
  } catch {
    return undefined;
  }
}

function Comparison({ sample, open, opening, failed }: {
  sample: string; open: Compare; opening: boolean; failed: boolean;
}) {
  const [reference, setReference] = useState<HprcReference>("hg38");
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ text: string; files?: Set<string> }>();
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    void Promise.all([loadManifest(), sampleFiles(sample)]).then(
      ([text, files]) => { if (active) setData({ text, files }); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [attempt, sample]);

  const tracks = useMemo(() => {
    if (!data) return null;
    try { return parseHprcTracks(data.text, sample, reference, data.files); }
    catch { return []; }
  }, [data, sample, reference]);

  return (
    <div className="hprc-comparison" role="group" aria-label={`Compare ${sample} epigenomes`}>
      <label>Align both haplotypes to{" "}
        <select value={reference} disabled={opening} onChange={e => setReference(e.target.value as HprcReference)}>
          <option value="hg38">hg38</option>
          <option value="t2t-chm13-v2.0">CHM13 v2.0</option>
        </select>
      </label>
      {error ? (
        <p role="alert">Couldn’t load the HPRC track list.{" "}
          <button className="underline" onClick={() => setAttempt(attempt + 1)}>Retry</button>
        </p>
      ) : !tracks ? <p role="status">Loading HPRC tracks…</p>
        : tracks.length ? (
          <Layers key={reference} tracks={tracks} opening={opening}
            onOpen={selected => open(sample, reference, selected)} />
        ) : <p role="alert">Both haplotype alignments are required. Try another reference or sample.</p>}
      {failed && <p role="alert">Couldn’t load the reference. Try opening the comparison again.</p>}
    </div>
  );
}

function Layers({ tracks, opening, onOpen }: {
  tracks: HprcTrack[]; opening: boolean; onOpen: (tracks: ITrackModel[]) => void;
}) {
  const available = assays.filter(([key]) => tracks.some(entry => entry.layer === key));
  const [selected, setSelected] = useState(() => new Set([
    "genes", tracks.some(t => t.layer === "methylation-ont") ? "methylation-ont" : "methylation-pacbio",
  ]));
  const included = tracks.filter(item => item.layer === "alignment" || selected.has(item.layer));
  return (
    <>
      {!tracks.some(track => track.layer === "genes") && <p>CAT2 genes are unavailable for this sample.</p>}
      <div className="hprc-layers">
        {available.map(([key, label]) => (
          <label key={key}>
            <input type="checkbox" checked={selected.has(key)} disabled={opening} onChange={() => {
              const next = new Set(selected);
              if (!next.delete(key)) next.add(key);
              setSelected(next);
            }} />
            {label}
          </label>
        ))}
      </div>
      <button className="hprc-open" disabled={opening}
        onClick={() => onOpen(included.map(item => item.track))}>
        {opening ? "Opening…" : `Open comparison · ${included.length} HPRC tracks`}
      </button>
    </>
  );
}

export default function HprcResults({ samples, selection, failed, onPick, onCompare }: Props) {
  const [start, setStart] = useState(0);
  const [expanded, setExpanded] = useState<string>();
  const end = Math.min(start + pageSize, samples.length);
  return (
    <section className="hprc-samples" aria-label="HPRC Pangenome">
      <div className="hprc-bar">
        <strong>HPRC Release 2</strong>
        <span>{samples.length > pageSize && `${start + 1}–${end} of `}{samples.length} {samples.length === 1 ? "sample" : "samples"}</span>
        <a href="https://epigenome.humanpangenome.org/?tab=sample" target="_blank" rel="noreferrer">Epigenome portal ↗</a>
        {samples.length > pageSize && (
          <div className="hprc-pages">
            <button disabled={!start} onClick={() => { setStart(start - pageSize); setExpanded(undefined); }}>Previous</button>
            <button disabled={end === samples.length} onClick={() => { setStart(end); setExpanded(undefined); }}>Next</button>
          </div>
        )}
      </div>
      {samples.slice(start, end).map(sample => {
        const { name, population } = sample;
        // An accession search can narrow the result to just haplotype 2.
        const pair = siteCatalog?.hprc?.find(item => item.name === name) ?? sample;
        const active = name === expanded;
        return (
          <div className="hprc-result" key={name}>
            <div className="hprc-row">
              <div className="hprc-id"><strong>{name}</strong>{population && <span>{population}</span>}</div>
              <div className="hprc-pair">
                {sample.assemblies.map(id => {
                  const hap = pair.assemblies.indexOf(id) + 1;
                  const opening = selection?.id === id;
                  return (
                    <button key={id} aria-label={`${name} haplotype ${hap} · ${id}`}
                      disabled={opening} onClick={() => onPick(sample, id)}>
                      <span>Hap {hap}</span> {opening ? "Opening…" : id}
                    </button>
                  );
                })}
              </div>
              {onCompare && (
                <button className="hprc-toggle" aria-expanded={active}
                  aria-label={`Compare epigenomes for ${name}`} onClick={() => setExpanded(active ? undefined : name)}>
                  Compare epigenomes <ChevronDownIcon className="w-4 h-4" />
                </button>
              )}
            </div>
            {failed && sample.assemblies.includes(failed.id) && (
              <p className="genark-status" role="alert">UCSC assembly unavailable.{" "}
                <button onClick={() => onPick(sample, failed.id)}>Retry</button>
              </p>
            )}
            {active && onCompare && (
              <Comparison sample={name} open={onCompare}
                opening={selection?.comparison?.sample === name} failed={failed?.comparison?.sample === name} />
            )}
          </div>
        );
      })}
    </section>
  );
}
