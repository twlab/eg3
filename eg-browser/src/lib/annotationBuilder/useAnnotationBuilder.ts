import { useEffect, useRef, useState } from "react";
import { generateUUID, TrackModel } from "wuepgg3-track";
import type { AnnotationResult, BuildInput, BuildMessage } from "./build";
import { copyOnly } from "../rememberedFiles/storage";
import Builder from "./build.worker?worker";

export function downloadAnnotation(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function annotationTrack({ files }: AnnotationResult, label: string, genome: string) {
  files.forEach(copyOnly);
  return new TrackModel({
    id: generateUUID(), type: "refbed", url: "", name: files[0].name,
    label: label.trim(), fileObj: files[0], files, metadata: { genome },
  });
}

// Both entry points use the same conversion, assembly checks and cancellation.
// The genome picker can start immediately. Build Gene Track waits for Build.
export function useAnnotationBuilder() {
  const active = useRef<Worker | undefined>(undefined);
  const [file, setFile] = useState<File>();
  const [label, setLabel] = useState("");
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<AnnotationResult>();
  const [error, setError] = useState("");
  useEffect(() => () => {
    active.current?.terminate();
    active.current = undefined;
  }, []);

  function build(input: File, chromosomes: BuildInput["chromosomes"]) {
    if (active.current) return;
    setProgress("Reading annotation…");
    setError("");
    function finish(message = "") {
      active.current?.terminate();
      active.current = undefined;
      setProgress("");
      setError(message);
    }
    try {
      const worker = new Builder();
      active.current = worker;
      worker.onmessage = ({ data }: MessageEvent<BuildMessage>) => {
        if (active.current !== worker) return;
        if ("status" in data) setProgress(data.status);
        else if ("error" in data) finish(data.error);
        else {
          finish();
          setResult(data.result);
        }
      };
      worker.onerror = worker.onmessageerror = () => {
        if (active.current === worker) finish("Could not complete the conversion. Try a smaller file or split it by chromosome.");
      };
      worker.postMessage({ file: input, chromosomes });
    } catch {
      finish("Could not start the converter in this browser.");
    }
  }

  function choose(input?: File, chromosomes?: BuildInput["chromosomes"]) {
    active.current?.terminate();
    active.current = undefined;
    setFile(input);
    const name = input?.name.replace(/\.gz$/i, "").replace(/\.(gtf|gff3?)$/i, "");
    setLabel(name?.trim().slice(0, 120) || "Genes");
    setResult(undefined);
    setProgress("");
    setError("");
    if (input && chromosomes) build(input, chromosomes);
  }

  return { file, label, setLabel, progress, result, error, choose, build };
}
