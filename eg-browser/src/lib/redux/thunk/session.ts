import { restorePosition } from "@/lib/restorePosition";
import { sessionComparison } from "@/lib/pangenomeSession";
import { siteConfig } from "@/lib/siteConfig";
import { importRegionSets } from "../regionSets";
import type { RootState } from "../createStore";
import { beginSessionOpen, matchesCustomGenome, sessionGenome } from "@/lib/sessionOpen";
import { hasSiteGenome, isCustomSessionGenome, siteCatalog } from "@/lib/genomeCatalog";
import {
  ITrackModel,
  GenomeSerializer,
  GenomeHubManager,
} from "wuepgg3-track";
import {
  setCurrentSession,
  updateCurrentSession,
  upsertSession,
} from "../slices/browserSlice";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { BrowserSession } from "../slices/browserSlice";
import { onRetrieveSession } from "@/lib/sessionBundles";
import { updateBundle } from "../slices/hubSlice";
import { generateUUID } from "wuepgg3-track";
import { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { addCustomGenomeRemote } from "./genome-hub";

function sessionGenomeId(session: any) {
  return session.genomeId || session.genomeName || session.id || session.name ||
    session.viewRegion?._navContext?._name;
}

export function convertSession(session: any, dispatch: any, site: GenomeConfig | null) {
  let newGenomeConfig = site;
  const curGenomeName = sessionGenomeId(session);
  if (session.userViewRegion) session = { ...session, viewRegion: session.userViewRegion };
  const tracks = session.tracks
    ? session.tracks
    : session.defaultTracks
      ? session.defaultTracks
      : [];
  if (!newGenomeConfig) {
    const local = GenomeHubManager.getInstance().getGenomeFromCache(curGenomeName);
    if (local) {
      newGenomeConfig = GenomeSerializer.deserialize(local);
    } else if (session.chromosomes?.length) {
      const genome = {
        id: curGenomeName,
        name: curGenomeName,
        chromosomes: session.chromosomes,
        defaultTracks: tracks.map((item: any) => ({ ...item, waitToUpdate: true })),
        defaultRegion: session.viewRegion,
      };
      dispatch(addCustomGenomeRemote(genome));
      newGenomeConfig = GenomeSerializer.deserialize(genome);
    }
  }

  if (!newGenomeConfig) {
    throw new Error("Invalid session file format, could not parse view region");
  }

  const coordinate = restorePosition(session, newGenomeConfig);
  const mappedTracks = tracks.map((track: any) => {
    return {
      ...track,
      id: generateUUID(),
      genome: curGenomeName,
      isSelected: false,
    } satisfies ITrackModel;
  });

  const genomeId = curGenomeName || newGenomeConfig.genome.getName();
  const pangenome = sessionComparison({ genomeId, customGenome: !site, pangenome: session.pangenome });
  session = {
    id: generateUUID(),
    genomeId,
    ...(pangenome && { pangenome }),
    customGenome: !site,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    title: session.title ? session.title : "",
    viewRegion: coordinate,
    userViewRegion: coordinate,
    tracks: mappedTracks,
    highlights: session.highlights ?? [],
    metadataTerms: session.metadataTerms ?? [],
    bundleId: siteConfig.sessionProvider === "firebase" ? session.bundleId || null : null,
    ...importRegionSets(session.regionSets, session.regionSetView ?? session.selectedRegionSet),
    overrideViewRegion: null,
    chromosomes: site ? null : session.chromosomes ?? null,
  } satisfies BrowserSession;

  return session;
}

export const importOneSession = createAsyncThunk(
  "session/importOneSession",
  async (
    {
      session,
      navigatingToSession = false,
    }: {
      session: any;
      navigatingToSession?: boolean;
    },
    thunkApi,
  ) => {
    const active = navigatingToSession
      ? beginSessionOpen(() => thunkApi.getState() as RootState)
      : null;
    const id = sessionGenomeId(session);
    const site = isCustomSessionGenome(id, session) ? null : await sessionGenome(id);
    if (thunkApi.signal.aborted || (active && !active())) return;
    // Only explicit custom views and older exports that include their own
    // chromosomes may use a local assembly when the site catalog is offline.
    if (!site && !session.customGenome &&
        (session.customGenome === false || !session.chromosomes?.length)) {
      throw new Error("The session's genome is unavailable on this site.");
    }
    if (!site && !siteCatalog?.isDirectoryId(id) && hasSiteGenome(id)) {
      if (!session.customGenome) throw new Error("The session's genome is unavailable on this site.");
      // A custom session may refer to a locally installed genome with the
      // same ID. Never install its chromosome list over a catalog assembly.
      const installed = await GenomeHubManager.getInstance().getGenomeById(id);
      if (thunkApi.signal.aborted || (active && !active())) return;
      if (!matchesCustomGenome(installed, session.chromosomes)) {
        throw new Error("The saved chromosome list does not match this custom genome.");
      }
    }
    session = convertSession(session, thunkApi.dispatch, site);

    if (!session.id || !session.genomeId || !session.viewRegion) {
      console.error("Invalid session file format", session);
      throw new Error("Invalid session file format");
    }

    if (!session.createdAt) session.createdAt = Date.now();
    if (!session.updatedAt) session.updatedAt = Date.now();

    session.id = generateUUID();

    thunkApi.dispatch(upsertSession(session));

    if (navigatingToSession) {
      thunkApi.dispatch(setCurrentSession(session.id));
    }
  },
);

export const addSessionsFromBundleId = createAsyncThunk(
  "session/addSessionsFromBundleId",
  async (sessionId: string, thunkApi) => {
    const response = await onRetrieveSession(sessionId);

    let sessionInView: any = null;
    if (response?.currentId && response.sessionsInBundle[response.currentId]) {
      sessionInView = response.sessionsInBundle[response.currentId].state;
      sessionInView["title"] =
        response.sessionsInBundle[response.currentId].label;
    } else if (response) {
      const keys = Object.keys(response.sessionsInBundle);
      if (keys.length > 0) {
        sessionInView = response.sessionsInBundle[keys[0]].state;
        sessionInView["title"] = response.sessionsInBundle[keys[0]].label;
      }
    }

    // const sessions = Object.values(response.sessionsInBundle).map(
    //   (session) => session.state
    // );

    // for (const session of sessions) {
    //   thunkApi.dispatch(importOneSession({ session }));
    // }

    if (sessionInView) {
      // Await/unwrap so a parse failure inside importOneSession propagates and
      // the caller can react (e.g. show a popup + fall back to the picker).
      sessionInView["bundleId"] = response?.bundleId;

      await thunkApi
        .dispatch(
          importOneSession({
            session: sessionInView,
            navigatingToSession: true,
          }),
        )
        .unwrap();
    } else {
      // Fetch returned nothing (bad id, empty bundle, or network error, since
      // onRetrieveSession swallows errors and returns null). Reject so the
      // caller shows the failure popup and lands on the genome picker.
      thunkApi.dispatch(setCurrentSession(null));
      throw new Error("Failed to fetch session bundle");
    }
  },
);

export const fetchBundle = createAsyncThunk(
  "bundle/fetchBundle",
  async (bundleId: string, thunkApi) => {
    if (siteConfig.sessionProvider === "firebase" && bundleId) {
      try {
        const retrieveId = bundleId;
        const resBundle = await onRetrieveSession(retrieveId);

        if (resBundle) {
          thunkApi.dispatch(updateBundle(resBundle));
        } else {
          thunkApi.dispatch(updateCurrentSession({ bundleId: null }));
          thunkApi.dispatch(
            updateBundle({
              bundleId: null,
              currentId: null,
              sessionsInBundle: null,
            }),
          );
        }
      } catch (e) {
        thunkApi.dispatch(updateCurrentSession({ bundleId: null }));
        thunkApi.dispatch(
          updateBundle({
            bundleId: null,
            currentId: null,
            sessionsInBundle: null,
          }),
        );
        // console.error(e);
      }
    }
  },
);
