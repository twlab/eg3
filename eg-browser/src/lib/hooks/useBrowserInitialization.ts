import { captureSessionLink, takeSessionLink, parseSessionLink, sessionMessage } from "../onlineSessions";
import { parseSharedLink } from "../accountSessions";
import { openLegacyBundle, takeLegacyBundle } from "../legacyBundles";
import { hasSiteGenome, loadSiteGenome } from "../genomeCatalog";
import { beginSessionOpen, openOnlineSession } from "../openOnlineSession";
import { siteConfig } from "@/lib/siteConfig";
import {
  createSession,
  upsertSession,
  selectCurrentSessionId,
  selectSessionById,
  setCurrentSession,
} from "../redux/slices/browserSlice";
import { useAppDispatch } from "../redux/hooks";
import { useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../redux/createStore";
import { showNotice } from "../redux/slices/utilitySlice";
import {
  convertLegacyCoordinate,
  convertLegacyHub,
  GenomeCoordinate,
  GenomeSerializer,
  getLegacyVocabularyUrls,
  ITrackModel,
  LegacyVocabulary,
  normalizeLegacyHubUrl,
  parseLegacyGftk,
  parseLegacyHubText,
} from "wuepgg3-track";
import {
  addSessionsFromBundleId,
  importOneSession,
} from "../redux/thunk/session";
import { generateUUID } from "wuepgg3-track";

import type { ConnectedHub } from "../ucscConnection";
import { addCustomTracksPool, connectUcscHub } from "../redux/slices/hubSlice";
import { refreshLocalGenomes } from "../redux/thunk/genome-hub";
import { hasPangenomeLink, takePangenomeLink } from "../pangenomeLink";
import { copyWithValidatedComparison } from "../shareableView";
import type { AssemblyLink } from "../assemblyLink";

export default function useBrowserInitialization(
  embedded: boolean, sessionId: string | null, persistent: boolean, assemblyLink?: AssemblyLink,
  openGraph?: (id: string, link: string) => void,
) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [reviewLink, setReviewLink] = useState<AssemblyLink>();

  // While a direct link opens, mounting the picker fetches every visible
  // species image. In an existing tab it can also fetch the previous tracks.
  // Only mount the destination, unless the user cancels or the lookup fails.
  const [openingGenome, setOpeningGenome] = useState(() => {
    if (!embedded && (assemblyLink || hasPangenomeLink())) return true;
    if (embedded || readLinkedSessionId()) return false;
    const target = new URLSearchParams(window.location.search).get("genome");
    // Even on the same assembly, a new link can have a different hub.
    // Only an exact link reload (above) should mount the saved tracks first.
    return !!target && hasSiteGenome(target);
  });

  // RootLayout resets the track table on every session switch. Install the
  // linked hub after that reset, only for the view that requested it.
  const hubRequest = useRef<AbortController | null>(null);
  const pendingHub = useRef<{ id: string; tracks: ITrackModel[]; ucsc?: ConnectedHub; graph?: string } | null>(null);
  useEffect(() => {
    const hub = pendingHub.current;
    if (hub && hub.id === sessionId) {
      if (hub.ucsc) dispatch(connectUcscHub(hub.ucsc));
      else dispatch(addCustomTracksPool(hub.tracks));
      if (hub.graph !== undefined) {
        if (openGraph) openGraph(hub.id, hub.graph);
        else dispatch(showNotice({ level: "info", message: "This link includes a pangenome comparison. Use the Full browser to see it." }));
      }
    }
    pendingHub.current = null;
  }, [dispatch, sessionId, openGraph]);

  // Load custom genomes from IndexedDB on startup. The `genomeHub` slice is
  // blacklisted from persistence, but `settings.customCollections` is persisted
  // — so after a refresh a collection still lists its custom genomes while the
  // genome data itself is gone until something reloads it. Without this, clicking
  // a persisted custom genome in the picker resolves to nothing (no session is
  // created) until the user opens a hub panel or uploads another genome.
  useEffect(() => {
    if (persistent) dispatch(refreshLocalGenomes());
  }, [dispatch, persistent]);

  // Edit tokens never enter URL query parameters or persisted state.
  // Handle links followed within an already open browser tab, too.
  useEffect(() => {
    if (embedded) return;
    const handleFragment = () => {
      captureSessionLink();
      const fragment = takeSessionLink();
      if (fragment) {
        setReviewLink(undefined);
        void loadSharedSession(fragment);
      }
    };
    window.addEventListener("hashchange", handleFragment);
    return () => window.removeEventListener("hashchange", handleFragment);
  }, [embedded]);

  async function loadSharedSession(fragment: string) {
    try {
      const key = fragment.startsWith("#shared=") ? parseSharedLink(fragment) : parseSessionLink(fragment);
      await openOnlineSession(dispatch, store.getState, key);
    } catch (error) {
      dispatch(showNotice({ level: "error", message: sessionMessage(error) }));
    }
  }

  useEffect(() => {
    // An explicit React embed owns its view. Its host page may have unrelated URL parameters.
    if (embedded) return;
    const fragment = takeSessionLink();
    const legacy = takeLegacyBundle();
    if (fragment) {
      setOpeningGenome(false);
      void loadSharedSession(fragment);
      return;
    }
    if (legacy !== undefined) {
      setOpeningGenome(false);
      void openLegacyBundle(dispatch, store.getState, legacy).catch(error => {
        dispatch(showNotice({ level: "error", message: sessionMessage(error) }));
      });
      return;
    }
    if (assemblyLink) {
      setReviewLink(assemblyLink);
      setOpeningGenome(false);
      return;
    }
    const searchParams = new URLSearchParams(window.location.search);
    // Messages about the link go to a banner rather than a blocking dialog, so
    // they never hold up the page that is loading underneath.
    const notify = (message: string, level: "info" | "error" = "error") =>
      dispatch(showNotice({ message, level }));

    // Reloading a link must not pile up sessions: if this tab already made a
    // session from this exact link and it still exists, go back to it (with
    // whatever the user changed since) instead of creating another copy.
    // Two comparisons can have the same query but different paths or tracks.
    // Attach the fragment only to the session created for this exact navigation.
    const graph = takePangenomeLink();
    const linkedSessionId = graph === undefined ? readLinkedSessionId() : null;
    // The address bar may still contain the original ?genome= link after
    // the user switches to another local or online session in this tab.
    if (linkedSessionId && performance.getEntriesByType("navigation").some(
      entry => (entry as PerformanceNavigationTiming).type === "reload",
    )) {
      const active = selectCurrentSessionId(store.getState());
      if (active && selectSessionById(store.getState(), active)) return;
    }
    if (
      linkedSessionId &&
      selectSessionById(store.getState(), linkedSessionId)
    ) {
      dispatch(setCurrentSession(linkedSessionId));
      return;
    }

    const genome = searchParams.get("genome");
    const hub = searchParams.get("hub");
    // with `hub`: display the hub's tracks without the genome's default tracks
    const noDefaultTracks = searchParams.has("noDefaultTracks");
    const position = searchParams.get("position");
    // Accept both `bundleId` and the shorthand `bundle`.
    const bundleId = searchParams.get("bundleId") || searchParams.get("bundle");
    const blob = searchParams.get("blob");
    const sessionFile = searchParams.get("sessionFile");

    // MARK: - Legacy URL Handling
    // Links written for the retired 1st-generation browser (/legacy/) are
    // redirected here by the web server with their query string intact.
    // `datahub` + `coordinate` are converted on the fly (see the genome block
    // below); `session` and `publichub` pointed at data that only existed on
    // the legacy server, so the best we can do is explain and load the genome.
    const session = searchParams.get("session");
    // the legacy browser accepted three names for the hub URL
    const datahub =
      searchParams.get("datahub") ||
      searchParams.get("datahub_jsonfile") ||
      searchParams.get("datahub_json");
    const coordinate = searchParams.get("coordinate");
    const publichub = searchParams.get("publichub");
    // `forceshowall`: display hub tracks that have no display mode set
    const forceShowAll = searchParams.has("forceshowall");
    // `gftk`: annotation tracks of the genome, as "name,mode,name,mode"
    const gftkEntry = parseLegacyGftk(searchParams.get("gftk"));

    if (session) {
      notify(
        "This link points to a session saved in the retired 1st-generation WashU Epigenome Browser. Those sessions can no longer be restored." +
          (genome ? " The genome is loaded with its default tracks instead." : ""),
        "info",
      );
    } else if (publichub) {
      notify(
        "This link points to a public hub of the retired 1st-generation WashU Epigenome Browser." +
          (genome ? " The genome is loaded with its default tracks instead;" : "") +
          " public hubs are available from the Tracks menu.",
        "info",
      );
    }

    // MARK: - Session Loading
    if (sessionFile) {
      (async () => {
        try {
          const file = await fetch(sessionFile).then((r) => r.json());

          await dispatch(
            importOneSession({ session: file, navigatingToSession: true }),
          ).unwrap();
        } catch (error) {
          console.error("Failed to load session file:", error);
          notify(
            "Failed to load the session file. Showing the genome picker instead.",
          );
          dispatch(setCurrentSession(null));
        }
      })();
    }

    if (blob) {
      try {
        const view = JSON.parse(decompressString(blob));
        if (!view || typeof view !== "object" || Array.isArray(view)) {
          throw new Error("Invalid session link");
        }
        const sessionData = copyWithValidatedComparison(view);

        sessionData.id = generateUUID();
        if (siteConfig.sessionProvider !== "firebase") sessionData.bundleId = null;

        if (graph !== undefined && !sessionData.customGenome && !sessionData.selectedRegionSet) {
          // Associate this one-time request only with the newly opened copy.
          // Never attach addresses to the serializable browser session.
          pendingHub.current = { id: sessionData.id, tracks: [], graph };
        }
        dispatch(upsertSession(sessionData));
        dispatch(setCurrentSession(sessionData.id));
        rememberLinkedSessionId(sessionData.id);
      } catch {
        notify("This view link could not be opened. Ask the sender for a new copy.");
      } finally {
        if (graph !== undefined) setOpeningGenome(false);
      }
    }

    if (bundleId && siteConfig.sessionProvider !== "firebase") {
      notify(
        siteConfig.sessionProvider === "api"
          ? "This site cannot open legacy bundles. Open the original site or load an exported session JSON file."
          : "Remote sessions are disabled on this site. Open the bundle on the site where it was saved, or load a session JSON file here.",
        "info",
      );
      if (!genome && !sessionFile && !blob) dispatch(setCurrentSession(null));
    } else if (bundleId) {
      dispatch(addSessionsFromBundleId(bundleId))
        .unwrap()
        .catch((error: unknown) => {
          console.error("Failed to import bundle:", error);
          notify(
            "Failed to fetch the session bundle. Showing the genome picker instead.",
          );
          dispatch(setCurrentSession(null));
        });
    }

    if (genome) {
      const controller = new AbortController();
      hubRequest.current = controller;
      (async () => {
        const current = beginSessionOpen(store.getState);
        const active = () => !controller.signal.aborted && current();
        const genomeConfig = await loadSiteGenome(genome);
        if (!active()) return;

        if (genomeConfig?.genome) {
          const genome = GenomeSerializer.serialize(genomeConfig);

          // What the session displays. Left empty, the session shows the
          // genome's default tracks.
          let displayedTracks: ITrackModel[] = [];
          // Every track of the hub, displayed or not, for the track table.
          let hubTracks: ITrackModel[] = [];
          let ucsc: ConnectedHub | undefined;
          let legacyPosition = convertLegacyCoordinate(coordinate);
          const withIds = (tracks: any[]): ITrackModel[] =>
            tracks.map((t) => ({
              ...t,
              id: generateUUID(),
              isSelected: false,
            }));

          genome.defaultTracks = genome.defaultTracks?.map((t) =>
            JSON.parse(JSON.stringify(t)),
          );

          if (hub) {
            try {
              // Same rule as loading a hub from the Tracks menu: the genome's
              // default tracks stay, and of the hub only the tracks marked
              // `showOnHubLoad` are displayed; the rest wait in the track
              // table. `noDefaultTracks` drops the default tracks.
              const { openBrowserHub } = await import("../ucscConnection");
              if (!active()) return;
              const result = await openBrowserHub(hub, genome.id, controller.signal);
              if (!active()) return;
              ucsc = result.ucsc;
              hubTracks = withIds(result.washu ?? []);
              const tracksToShow = hubTracks.filter(
                (t: any) => t.showOnHubLoad,
              );
              if (tracksToShow.length > 0) {
                displayedTracks = noDefaultTracks
                  ? tracksToShow
                  : [...withIds(genome.defaultTracks ?? []), ...tracksToShow];
              }
            } catch (error) {
              if (!active()) return;
              notify(
                "Unable to load hub data. " + (error instanceof Error ? error.message : "Check the URL and CORS settings."),
              );
            }
          } else if (datahub || gftkEntry) {
            // Legacy (1st-generation) datahub: relaxed JSON in the old track
            // vocabulary. Convert it to current tracks instead of failing.
            try {
              const hubUrl = datahub ? normalizeLegacyHubUrl(datahub) : undefined;
              const legacyHub = hubUrl
                ? parseLegacyHubText(await fetchLegacyHubText(hubUrl))
                : [];
              if (gftkEntry) {
                legacyHub.push(gftkEntry);
              }
              const converted = convertLegacyHub(legacyHub, {
                genome: genomeConfig.genome.getName(),
                hubUrl,
                nativeTracks: genome.defaultTracks ?? [],
                forceShowAll,
                vocabularies: await fetchLegacyVocabularies(legacyHub),
              });
              // a legacy hub names its own annotation tracks, so it replaces
              // the default tracks rather than adding to them
              displayedTracks = withIds(converted.tracks);
              hubTracks = [
                ...displayedTracks,
                ...withIds(converted.hiddenTracks),
              ];
              legacyPosition = legacyPosition ?? converted.position;
              if (converted.warnings.length > 0) {
                console.warn(
                  "Legacy datahub converted with warnings:\n" +
                    converted.warnings.join("\n"),
                );
              }
            } catch (error) {
              console.error("Failed to load legacy datahub:", error);
              notify(
                "Unable to load the datahub from this legacy link. The hub file appears to be malformed or inaccessible. Default tracks are loaded instead.",
              );
            }
          }

          const viewRegion = position || legacyPosition;

          if (!active()) return;
          const sessionId = generateUUID();
          pendingHub.current = { id: sessionId, tracks: hubTracks, ucsc, graph };
          dispatch(
            createSession({
              id: sessionId,
              genome,
              viewRegion: viewRegion
                ? (viewRegion as GenomeCoordinate)
                : undefined,
              additionalTracks: displayedTracks,
            }),
          );
          if (ucsc) notify("UCSC hub connected. Open Tracks and choose " + ucsc.name + " to browse tracks.", "info");
          rememberLinkedSessionId(sessionId);
        } else if (hasSiteGenome(genome)) {
          notify(`Couldn’t load the assembly file for ${genome}. Select it again in the genome picker to retry.`);
        } else {
          notify("The assembly in this link is unavailable on this site. Check the assembly ID or choose another genome.");
        }
      })().finally(() => {
        if (!controller.signal.aborted) setOpeningGenome(false);
      });
      return () => controller.abort();
    }
  }, [embedded]);

  function keepPreviousSession() {
    hubRequest.current?.abort();
    beginSessionOpen(store.getState);
    setOpeningGenome(false);
  }
  return { openingGenome, keepPreviousSession, reviewLink, closeReview: () => setReviewLink(undefined) };
}

// Which session this tab created from the link in its address bar. Kept in
// sessionStorage, so it lasts across reloads of the tab but is not shared with
// other tabs or later visits, which get their own fresh session from the link.
const LINKED_SESSION_KEY = "eg3:linkedSession";

function readLinkedSessionId(): string | null {
  try {
    const stored = JSON.parse(
      window.sessionStorage.getItem(LINKED_SESSION_KEY) || "null",
    );
    return stored &&
      window.location.search &&
      stored.search === window.location.search
      ? stored.sessionId
      : null;
  } catch (error) {
    return null; // storage unavailable or unreadable: just load the link
  }
}

function rememberLinkedSessionId(sessionId: string) {
  try {
    window.sessionStorage.setItem(
      LINKED_SESSION_KEY,
      JSON.stringify({ search: window.location.search, sessionId }),
    );
  } catch (error) {
    // storage unavailable: a reload will create a new session, as before
  }
}

/**
 * Fetches the text of a legacy datahub. Hubs from that era are often linked
 * with http://, which a page served over https may not load, so a failed
 * http request is retried over https.
 */
async function fetchLegacyHubText(url: string): Promise<string> {
  const fetchText = async (target: string) => {
    const response = await fetch(target);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching ${target}`);
    }
    return response.text();
  };
  try {
    return await fetchText(url);
  } catch (error) {
    if (url.startsWith("http://")) {
      return fetchText(url.replace("http://", "https://"));
    }
    throw error;
  }
}

/**
 * Fetches the metadata vocabularies a legacy hub links to, so track metadata
 * shows term names instead of numeric ids. Best effort: a vocabulary that
 * cannot be loaded in time is left out, and its ids are then dropped.
 */
async function fetchLegacyVocabularies(
  legacyHub: any[],
): Promise<{ [key: string]: LegacyVocabulary }> {
  const urls = getLegacyVocabularyUrls(legacyHub);
  const vocabularies: { [key: string]: LegacyVocabulary } = {};
  await Promise.all(
    Object.keys(urls).map(async (key) => {
      try {
        const response = await fetch(urls[key], {
          signal: AbortSignal.timeout(10000),
        });
        if (response.ok) {
          vocabularies[key] = await response.json();
        }
      } catch (error) {
        console.warn(`Could not load metadata vocabulary "${key}":`, error);
      }
    }),
  );
  return vocabularies;
}

function decompressString(compressed: string): string {
  const dec = compressed
    .replace(/\./g, "+")
    .replace(/_/g, "/")
    .replace(/-/g, "=");
  const binary = atob(dec);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}
