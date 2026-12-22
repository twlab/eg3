import { useCallback, useEffect, useRef, useState } from "react";
import ProjectWorker from "./project.worker?worker";
import type { Request, Response } from "./project.worker";

export default function useProjectJob() {
  const current = useRef<Worker | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => { current.current?.terminate(); current.current = null; }, []);

  const cancel = useCallback(() => {
    current.current?.terminate();
    current.current = null;
    setStatus("");
    setError("");
  }, []);

  const run = useCallback((request: Request, done: (result: Exclude<Response, { status: string } | { error: string }>) => void) => {
    cancel();
    setStatus("Reading files…");
    try {
      const worker = current.current = new ProjectWorker();
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        if (current.current !== worker) return;
        if ("status" in data) return setStatus(data.status);
        cancel();
        if ("error" in data) setError(data.error);
        else done(data);
      };
      worker.onerror = () => {
        if (current.current !== worker) return;
        cancel();
        setError("Could not read the project. Check that the files are available and try again.");
      };
      worker.postMessage(request);
    } catch {
      cancel();
      setError("Could not start the project check. Try reopening this panel.");
    }
  }, [cancel]);
  return { status, error, cancel, run };
}
