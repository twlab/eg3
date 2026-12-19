import { useEffect, useState, type ComponentProps } from "react";

type Tracks = typeof import("wuepgg3-track/src/track-container").TrackContainerRepresentable;
let loaded: Tracks | undefined;

async function loadTracks() {
  const module = await import("wuepgg3-track/src/track-container");
  loaded = module.TrackContainerRepresentable;
  return loaded;
}

export function prepareTracks() {
  // Report errors only if the user actually opens the view.
  if (!loaded) void loadTracks().catch(() => {});
}

export default function TrackRenderer(props: ComponentProps<Tracks>) {
  // Show a preloaded renderer on the first render, without an extra loading
  // transition when the assembly and renderer finish at nearly the same time.
  const [Renderer, setRenderer] = useState(() => loaded);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Renderer) return;
    let active = true;
    void loadTracks().then(
      component => { if (active) setRenderer(() => component); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [Renderer]);
  if (failed) return (
    <div role="alert">
      Couldn’t load the track viewer.{" "}
      <button type="button" className="underline" onClick={() => window.location.reload()}>Reload page</button>
    </div>
  );
  return Renderer ? <Renderer {...props} /> : <div role="status">Loading tracks…</div>;
}
