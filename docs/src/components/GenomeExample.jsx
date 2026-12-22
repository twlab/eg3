import React, { useEffect, useRef, useState } from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import { supportsProjects, useEmbedVersion } from "./EmbedDownload";
import examples from "../../../scripts/genome-examples/examples.json";
import { openExample } from "./openExample.mjs";
import styles from "./GenomeExample.module.css";

// Serve the same verified downloads whether or not the pinned embed package
// can open a local ZIP. Load code and data only on an explicit request.
export default function GenomeExample({ id }) {
  const example = examples.find(item => item.id === id);
  const canExplore = supportsProjects(useEmbedVersion());
  const embedUrl = useBaseUrl("/downloads/embed/embed.js");
  const readerUrl = useBaseUrl("/downloads/embed/project.js");
  const projectUrl = useBaseUrl("/downloads/genomes/" + id + ".eg3.zip");
  const inputsUrl = useBaseUrl("/downloads/genomes/" + id + "-inputs.zip");
  const host = useRef(null);
  const viewer = useRef(null);
  const [sequence, setSequence] = useState("");
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    const { signal } = abort;
    async function mount() {
      setStatus("loading");
      const panel = await openExample(host.current, { id, embedUrl, readerUrl, projectUrl, signal });
      signal.throwIfAborted();
      viewer.current = panel;
      panel.on("regionChange", () => setSequence(""));
      setStatus("ready");
    }
    mount().catch(() => {
      if (signal.aborted) return;
      setStatus("error");
      setOpen(false);
    });
    return () => {
      abort.abort();
      viewer.current = null;
    };
  }, [open, id, embedUrl, readerUrl, projectUrl]);

  async function showSequence() {
    const panel = viewer.current;
    panel.setRegion(example.dnaRegion);
    // On narrow screens the track can only fit colored blocks.
    try {
      const dna = await panel.getSequence();
      if (viewer.current === panel && panel.getView().viewRegion === example.dnaRegion) setSequence(dna);
    } catch {
      if (viewer.current === panel) setSequence("Could not read this sequence.");
    }
  }

  return (
    <section className={styles.example} aria-label={example.title}>
      <div className={styles.actions}>
        {canExplore && (
          <button className="button button--primary" type="button" aria-expanded={open}
            onClick={() => { setStatus("idle"); setSequence(""); setOpen(!open); }}>
            {open ? (status === "loading" ? "Cancel" : "Close viewer") : "Explore here"}
          </button>
        )}
        <a className="button button--outline button--primary" href={projectUrl} download>Project ZIP</a>
        <a href={inputsUrl} download>FASTA + GTF (ZIP)</a>
      </div>
      {status === "loading" && <p role="status">Opening {example.species}…</p>}
      {status === "error" && <p role="alert">Could not open this example here. Try again or download the project ZIP for the full Browser.</p>}
      <div ref={host} />
      {status === "ready" && (
        <div className={styles.controls}>
          <span>Use <strong>Find gene</strong> to search for <code>{example.geneId}</code>.</span>
          <button type="button" onClick={showSequence}>Show 40 bases</button>
          <button type="button" onClick={() => viewer.current.setRegion(example.region)}>Reset view</button>
        </div>
      )}
      {sequence && <output className={styles.sequence}>{sequence}</output>}
    </section>
  );
}
