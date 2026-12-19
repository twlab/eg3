import { useEffect, useState, type ComponentProps } from "react";
import { load3Dmol } from "./load3Dmol";

type Viewer = typeof import("./ThreedmolContainer").default;

export default function G3dViewer(props: ComponentProps<Viewer>) {
  const [Viewer, setViewer] = useState<Viewer>();
  const [failure, setFailure] = useState<"module" | "library">();

  useEffect(() => {
    if (failure) return;
    let active = true;
    // ThreedmolContainer reads the global in its constructor. Wait for both
    // downloads before mounting it, and leave the 2D panel usable meanwhile.
    Promise.allSettled([load3Dmol(), import("./ThreedmolContainer")]).then(
      ([library, module]) => {
        if (!active) return;
        if (module.status === "rejected") setFailure("module");
        else if (library.status === "rejected") setFailure("library");
        else setViewer(() => module.value.default);
      },
    );
    return () => {
      active = false;
    };
  }, [failure]);

  if (Viewer) return <Viewer {...props} />;
  if (!failure) return <div role="status">Loading 3D viewer…</div>;

  // Browsers can cache failed module imports for this page's lifetime.
  // The classic script can be requested again in place.
  return (
    <div role="alert">
      Could not load the 3D viewer.{" "}
      {failure === "module" ? (
        <button type="button" onClick={() => window.location.reload()}>
          Reload page
        </button>
      ) : (
        <button type="button" onClick={() => setFailure(undefined)}>
          Retry
        </button>
      )}
    </div>
  );
}
