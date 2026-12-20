import { useEffect, useRef, useState } from "react";
import { onIndexReload } from "../../../geneSearch/indexClient";
import { resolveLabelFile } from "../../../geneSearch/regionLookup";
import type { SearchTab } from "../../../geneSearch/sources";
import type Gene from "../../../models/Gene";
import type Genome from "../../../models/Genome";
import type { GenomeConfig } from "../../../models/genomes/GenomeConfig";
import GeneSearchBoxBase from "./GeneSearchBoxBase";

type LabelGroup = Awaited<ReturnType<typeof resolveLabelFile>>["loci"];
type AddFile = (name: string, loci: LabelGroup) => boolean;

interface GeneSearchBox3DProps {
  color: string;
  background: string;
  setGeneCallback: (gene: Gene) => void;
  genomeConfig: GenomeConfig;
  tabs: SearchTab[];
  labelStyle: string;
  onAddFile: AddFile;
}

export default function GeneSearchBox3D({
  setGeneCallback, labelStyle, onAddFile, ...props
}: GeneSearchBox3DProps) {
  return <GeneSearchBoxBase {...props} onGeneSelected={setGeneCallback} simpleMode
    renderFooter={tab => (
      <LabelFile key={JSON.stringify([labelStyle, tab])} tab={tab}
        genome={props.genomeConfig.genome} onAddFile={onAddFile} />
    )}
  />;
}

// Keep the file reader inside the selected search panel. Changing the
// source or label style or closing the drawer retires any pending import.
function LabelFile({ tab, genome, onAddFile }: {
  tab?: SearchTab; genome: Genome; onAddFile: AddFile;
}) {
  const pending = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const namesUrl = tab?.source?.namesUrl;

  function stop() {
    pending.current?.abort();
    pending.current = null;
    setLoading(false);
    setStatus("Import stopped.");
  }

  useEffect(() => {
    const unsubscribe = namesUrl && onIndexReload(namesUrl, () => {
      if (pending.current) stop();
    });
    return () => {
      if (unsubscribe) unsubscribe();
      pending.current?.abort();
    };
  }, [namesUrl]);

  async function upload(file: File) {
    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setError("");
    setStatus("Reading " + file.name + "…");
    try {
      const { loci, skipped } = await resolveLabelFile(await file.text(), genome, tab, request.signal);
      if (request.signal.aborted) return;
      setStatus("");
      if (!loci.length) {
        setError(skipped ? "No matching locations. Check the gene source or coordinates."
          : "This file has no genes or regions.");
      } else if (!onAddFile(file.name, loci)) {
        setError("This file name is already in use. Remove the existing group or rename the file.");
      } else {
        setStatus(loci.length + " added" +
          (skipped ? " · " + skipped + " skipped (unmatched, ambiguous or invalid)" : ""));
      }
    } catch {
      if (request.signal.aborted) return;
      setStatus("");
      setError(tab ? "Could not read the file or load " + tab.label + ". Try again."
        : "Could not read the file. Try again.");
    } finally {
      if (pending.current === request) {
        request.abort();
        pending.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <div className="eg-3d-label-file">
      <label className="subsection-title">
        Upload genes/regions file
        <input type="file" disabled={loading}
          onClick={event => { event.currentTarget.value = ""; }}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void upload(file);
          }}
        />
      </label>
      <p>{tab?.source ? "One exact symbol, ID or region per line. Uses " + tab.label + "."
        : tab ? "One name or region per line. Names go to the reference service."
          : "Coordinates only. Enter one region per line."} BED files are supported.</p>
      {status && <div role="status">{status}{" "}
        {loading && <button type="button" onClick={stop}>Stop</button>}
      </div>}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
