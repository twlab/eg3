// The standalone site serves 3Dmol next to its entry page. An embed can
// provide the global itself, without any requests to the host's web root.
let pending: Promise<void> | undefined;

function ready() {
  return typeof window.$3Dmol?.createViewer === "function";
}

export function load3Dmol(): Promise<void> {
  if (ready()) return Promise.resolve();
  if (pending) return pending;
  if (!document.body.hasAttribute("data-eg3-standalone")) {
    return Promise.reject(new Error("The embedding page must provide 3Dmol."));
  }

  // Multiple 3D panels and React StrictMode replays share an in-flight load.
  pending = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = import.meta.env.BASE_URL + "3Dmol-min.js";
    script.async = true;
    const failed = () => {
      script.remove();
      reject(new Error("Could not load 3Dmol."));
    };
    script.onerror = failed;
    script.onload = () => (ready() ? resolve() : failed());
    document.head.appendChild(script);
  }).finally(() => {
    pending = undefined;
  });
  return pending;
}
