import { useEffect, useState } from "react";
import RootLayout from "./components/root-layout/RootLayout";
import type { AssemblyLink } from "./lib/assemblyLink";
import AppProvider from "./lib/redux/AppProvider";
import { PagePortalContext, type GenomeCoordinate } from "wuepgg3-track";
import "./index.css";
import { StoreConfig } from "./lib/redux/createStore";
import { SessionData } from "./lib/hooks/useSessionData";
import SessionDataMonitor from "./components/SessionDataMonitor";

/**
 * Props for the `App` component.
 */
export interface AppProps {
  /** Each embed owns an in-memory store. Set storeId to share it and enablePersistence to save locally. */
  storeConfig?: StoreConfig;

  /** Initial view region. String or object with `genomeCoordinate`. */
  viewRegion?:
    | string
    | { genomeCoordinate: string | GenomeCoordinate }
    | null;
  /** Genome name to load, e.g. 'hg38'. */
  genomeName?: string;
  /** Array of track configurations to render. */
  tracks?: Array<any>;
  /** Remote JSON or JSON5 data hub. Display tracks marked showOnHubLoad. */
  dataHub?: string;
  /** Alias for dataHub. */
  dataHubUrl?: string;
  /** Optional window width in pixels for responsive layout. */
  windowWidth?: number;
  /** Chromosome list or mapping used by the genome picker. */
  chromosomes?: any;
  /** Show the genome navigator panel. */
  showGenomeNavigator?: boolean;
  /** Show the top navigation bar. */
  showNavBar?: boolean;
  /** Show the toolbar controls. */
  showToolBar?: boolean;
  /** Show the credits and Terms of Use footer. Hidden by default in embeds. */
  showDisclosure?: boolean;
  /** Desired app width in pixels. */
  width?: number;
  /** Desired app height in pixels. */
  height?: number;
  darkMode?: boolean;
  onSessionUpdate?: (data: SessionData | null) => void;
}

/** Website entry point. Keep the existing session library and tab restore behavior. */
export function StandaloneApp({ assemblyLink }: { assemblyLink?: AssemblyLink }) {
  return (
    <AppProvider storeConfig={{ storeId: "root", enablePersistence: true }}>
      <RootLayout standalone assemblyLink={assemblyLink} showDisclosure={window.self === window.top} />
    </AppProvider>
  );
}

/** Package entry point. Host pages own their URL and storage, even without initial props. */
export default function App(props: AppProps) {
  const [overlay] = useState(() => {
    if (typeof document === "undefined") return null;
    const target = document.createElement("div");
    target.className = "wuepgg-browser";
    target.style.display = "contents";
    return target;
  });
  useEffect(() => {
    if (!overlay) return;
    document.body.appendChild(overlay);
    return () => overlay.remove();
  }, [overlay]);

  return (
    <div className="wuepgg-browser">
      <PagePortalContext.Provider value={overlay}>
        <AppProvider storeConfig={props.storeConfig}>
          {props.onSessionUpdate && <SessionDataMonitor onSessionUpdate={props.onSessionUpdate} />}
          <RootLayout {...props} standalone={false} />
        </AppProvider>
      </PagePortalContext.Provider>
    </div>
  );
}
