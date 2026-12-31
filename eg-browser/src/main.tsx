import { createRoot } from "react-dom/client";
import "./index.css";
import { StandaloneApp as App } from "./App.tsx";
import { captureLoginCallback, restoreSignIn } from "./lib/accountAuth";
import { captureLegacyBundle } from "./lib/legacyBundles";
import { capturePangenomeLink, graphPrefix } from "./lib/pangenomeLink";
import { captureAssemblyLink } from "./lib/assemblyLink";
import { captureSessionLink } from "./lib/onlineSessions";
import { captureLiveLink } from "./lib/liveApi";
import LiveViewer from "./components/sessions/LiveViewer";
import { loadSiteConfig, siteConfig } from "./lib/siteConfig";
import { loadGenomeCatalog } from "./lib/genomeCatalog";
import { prepareTracks } from "./components/genome-view/TrackRenderer";
import { startVersionCheck } from "./versionCheck";

// Remove service workers left behind by older deployments so they can't
// serve stale cached builds. Version updates are handled by polling instead.
navigator.serviceWorker
  ?.getRegistrations()
  .then((registrations) => registrations.forEach((r) => r.unregister()))
  .catch(() => {});

// Pasting a viewer link into an open Browser tab can be a same-document
// navigation. Run the same pre-analytics bootstrap as a fresh tab.
window.addEventListener("hashchange", event => {
  if (window.location.hash.startsWith("#live=") || window.location.hash.startsWith(graphPrefix)) {
    event.stopImmediatePropagation();
    window.location.reload();
  }
}, { capture: true });

capturePangenomeLink();
const viewer = captureLiveLink();
// Direct links need a renderer. Fetch it alongside the site settings and
// catalog so the selected genome doesn't wait on a second round trip.
if (viewer || new URLSearchParams(window.location.search).get("genome")) prepareTracks();
if (viewer !== undefined) {
  void loadSiteConfig().then(async () => {
    await loadGenomeCatalog(siteConfig.genomeCatalogUrl);
    createRoot(document.getElementById("root")!).render(<LiveViewer viewer={viewer} />);
  });
} else if (!captureLoginCallback()) {
  captureSessionLink();
  startVersionCheck();
  void loadSiteConfig().then(async () => {
    captureLegacyBundle();
    const assemblyLink = captureAssemblyLink();
    const root = document.getElementById("root")!;
    const loading = setTimeout(() => {
      root.textContent = siteConfig.genomeCatalogUrl ? "Opening browser…" : "Restoring sign-in…";
    }, 250);
    // Neither optional service should hold up the other or prevent local use.
    await Promise.allSettled([
      restoreSignIn(),
      loadGenomeCatalog(siteConfig.genomeCatalogUrl),
    ]);
    clearTimeout(loading);
    createRoot(root).render(<App assemblyLink={assemblyLink} />);
  });
}
