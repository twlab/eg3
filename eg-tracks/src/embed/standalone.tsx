import { createRoot } from "react-dom/client";
import type { Browser, ViewerInput } from "./api";
import { loadAssembly } from "./assembly";
import { createController } from "./controller";
import { Panel } from "./Panel";

const mounted = new WeakSet<HTMLElement>();

/** Resolves once the assembly and optional hub are ready. Rows then load independently. */
export async function createBrowser(
  element: HTMLElement, options: ViewerInput & { signal?: AbortSignal },
): Promise<Browser> {
  if (!(element instanceof HTMLElement)) throw new TypeError("Pass a container element.");
  if (mounted.has(element)) throw new Error("Destroy the previous browser in this container first.");
  mounted.add(element);
  const holder = document.createElement("div");
  holder.setAttribute("role", "status");
  holder.textContent = "Loading genome…";
  element.append(holder);
  let cleanup = () => {};
  let disposed = false;
  function destroy() {
    if (disposed) return;
    disposed = true;
    mounted.delete(element);
    cleanup();
    cleanup = () => {};
    holder.remove();
  }
  try {
    const { genomeName, viewRegion, dataHub, tracks, signal } = options;
    const config = await loadAssembly(genomeName, options);
    signal?.throwIfAborted();
    const browser = createController(config, viewRegion, tracks, options.reference);
    cleanup = browser.destroy;
    signal?.addEventListener("abort", destroy, { once: true });
    if (dataHub) await browser.loadHub(dataHub);
    signal?.throwIfAborted();
    holder.removeAttribute("role");
    holder.replaceChildren();
    const root = createRoot(holder);
    cleanup = () => {
      signal?.removeEventListener("abort", destroy);
      browser.destroy();
      root.unmount();
    };
    root.render(<Panel browser={browser} options={options} />);
    if (options.onRegionChange) {
      browser.on("regionChange", options.onRegionChange);
      options.onRegionChange(browser.getView());
    }
    const { getView, getSequence, setRegion, on, setTracks, loadHub } = browser;
    return { getView, getSequence, setRegion, setTracks, loadHub, on, destroy };
  } catch (error) {
    options?.signal?.removeEventListener("abort", destroy);
    destroy();
    throw error;
  }
}
