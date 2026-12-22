import { useEffect, useMemo, useRef, useState } from "react";
import isEqual from "lodash/isEqual";
import { loadAssembly } from "./assembly";
import { createController, type Controller } from "./controller";
import type { ViewerInput } from "./api";
import { Panel } from "./Panel";

function ConnectedViewer({ browser, options }: { browser: Controller; options: ViewerInput }) {
  const { viewRegion, tracks, dataHub } = options;
  const [regionError, setRegionError] = useState(false);
  const [trackError, setTrackError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [hub, setHub] = useState<{ url?: string; failed?: boolean }>();
  const last = useRef<string | undefined>(undefined);
  const callback = useRef(options.onRegionChange);
  useEffect(() => { callback.current = options.onRegionChange; });

  useEffect(() => {
    try {
      browser.setRegion(viewRegion ?? browser.config.defaultRegion);
      setRegionError(false);
    } catch {
      setRegionError(true);
    }
  }, [browser, viewRegion]);
  useEffect(() => {
    // StrictMode replays subscriptions. Publish a view once, including on mount.
    const notify = (view: ReturnType<Controller["getView"]>) => {
      if (last.current === view.viewRegion) return;
      last.current = view.viewRegion;
      callback.current?.(view);
    };
    notify(browser.getView());
    return browser.on("regionChange", notify);
  }, [browser]);
  useEffect(() => {
    try {
      browser.setInline(tracks);
      setTrackError(false);
    } catch {
      setTrackError(true);
    }
  }, [browser, tracks]);

  useEffect(() => {
    let active = true;
    if (!dataHub) {
      setHub({ url: dataHub });
    } else {
      setHub(undefined);
      browser.loadHub(dataHub).then(
        () => { if (active) setHub({ url: dataHub }); },
        () => { if (active) setHub({ url: dataHub, failed: true }); },
      );
    }
    return () => { active = false; browser.clearHub(); };
  }, [browser, dataHub, attempt]);

  if (regionError || trackError) return <div role="alert">
    {regionError ? "Invalid genomic region." : "Supply a type for each track."}
  </div>;
  if (!hub || hub.url !== dataHub) return <div role="status">Loading tracks…</div>;
  if (hub.failed) return <div role="alert">
    Could not open the data hub. Check its URL and showOnHubLoad settings.{" "}
    <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button>
  </div>;
  return <Panel browser={browser} options={options} />;
}

export default function GenomeViewer(options: ViewerInput) {
  const { genomeName, catalogUrl, genomeUrl } = options;
  const [reference, setReference] = useState(options.reference);
  if (!isEqual(reference, options.reference)) setReference(options.reference);
  const [customGenome, setCustomGenome] = useState(options.customGenome);
  // Inline JSON is often recreated in response to onRegionChange.
  if (!isEqual(customGenome, options.customGenome)) setCustomGenome(options.customGenome);
  const [retry, setRetry] = useState(0);
  const request = useMemo(() => ({
    genomeName, catalogUrl, genomeUrl, customGenome, reference,
  }), [genomeName, catalogUrl, genomeUrl, customGenome, reference, retry]);
  const [result, setResult] = useState<{ request: typeof request; browser?: Controller }>();
  useEffect(() => {
    const abort = new AbortController();
    let instance: Controller | undefined;
    loadAssembly(request.genomeName, { ...request, signal: abort.signal }).then(config => {
      if (abort.signal.aborted) return;
      instance = createController(config, undefined, undefined, request.reference);
      setResult({ request, browser: instance });
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ request });
    });
    return () => { abort.abort(); instance?.destroy(); };
  }, [request]);

  if (result?.request !== request) return <div role="status">Loading genome…</div>;
  if (!result.browser) return <div role="alert">
    Could not load this assembly. Check the genome ID, assembly file or catalog.{" "}
    <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button>
  </div>;
  return <ConnectedViewer browser={result.browser} options={options} />;
}
