import {
  GenomeCoordinate,
  IGenome,
  IHighlightInterval,
  ITrackModel,
} from "wuepgg3-track";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";
import isEqual from "lodash/isEqual";
import type { ComparisonView } from "@/components/pangenome/sharedView";
import type { RegionSetMemory } from "../regionSets";
import {
  createEntityAdapter,
  createSlice,
  PayloadAction,
} from "@reduxjs/toolkit";

import { restoreTracks, sessionKey, type FileGroup } from "../../rememberedFiles/tracks";
import { RootState } from "../createStore";
import { generateUUID } from "wuepgg3-track";
export type uuid = string;

export interface BrowserSession {
  id: uuid;
  createdAt: number;
  updatedAt: number;
  bundleId: string | null; // stays null until the user save their current session, load session, or get sessions from Url param
  title: string;
  genomeId: uuid;
  viewRegion: GenomeCoordinate | null;
  userViewRegion: GenomeCoordinate | null;
  tracks: ITrackModel[];
  customTracksPool?: ITrackModel[];
  highlights: IHighlightInterval[];
  metadataTerms: string[];
  regionSets: IRegionSet[];
  selectedRegionSet: IRegionSet | null;
  regionSetMemory?: RegionSetMemory;
  pangenome?: ComparisonView;
  overrideViewRegion: GenomeCoordinate | null;
  customGenome?: boolean | null;
  chromosomes?: Array<{ name: string; length: number }> | null;
  height?: null | number;
  width?: null | number;
}

// MARK: - State

const browserSessionAdapter = createEntityAdapter<BrowserSession>({
  sortComparer: (a, b) => a.createdAt - b.createdAt,
});

export const browserSlice = createSlice({
  name: "browser",
  initialState: {
    currentSession: null as uuid | null,
    sessions: browserSessionAdapter.getInitialState(),
  },
  reducers: {
    createSession: {
      // Allocate stable session and track IDs before dispatch. The custom
      // genome builder can then finish saving any opted-in files first.
      prepare(input: {
        id?: string;
        genome: IGenome;
        title?: string;
        viewRegion?: GenomeCoordinate;
        additionalTracks?: ITrackModel[];
        width?: null | number;
        height?: null | number;
      }) {
        const { genome, additionalTracks, viewRegion } = input;
        const tracks = additionalTracks?.length ? additionalTracks : genome.defaultTracks ?? [];
        const now = Date.now();
        const payload: BrowserSession = {
          id: input.id || generateUUID(),
          createdAt: now,
          updatedAt: now,
          title: input.title ?? "",
          bundleId: null,
          customGenome: genome.customGenome || null,
          chromosomes: genome.customGenome ? genome.chromosomes ?? null : null,
          viewRegion: viewRegion ?? genome.defaultRegion,
          overrideViewRegion: viewRegion ?? null,
          userViewRegion: null,
          tracks: tracks.map(track => ({ ...track, id: generateUUID(), isSelected: false })),
          genomeId: genome.id,
          highlights: [],
          metadataTerms: [],
          regionSets: [],
          selectedRegionSet: null,
          width: input.width ?? null,
          height: input.height ?? null,
        };
        return { payload };
      },
      reducer(state, action: PayloadAction<BrowserSession>) {
        // Storage headroom, rather than a fixed session count, drives pruning.
        browserSessionAdapter.addOne(state.sessions, action.payload);
        state.currentSession = action.payload.id;
      },
    },
    updateSession: (
      state,
      action: PayloadAction<{ id: uuid; changes: Partial<BrowserSession> }>,
    ) => {
      browserSessionAdapter.updateOne(state.sessions, {
        id: action.payload.id,
        changes: {
          ...action.payload.changes,
          updatedAt: Date.now(),
        },
      });
    },
    updateCurrentSession: (
      state,
      action: PayloadAction<Partial<BrowserSession>>,
    ) => {
      if (state.currentSession) {
        const changes = { ...action.payload };
        if (changes["tracks"]) {
          changes.tracks = changes.tracks!.map((track) => {
            if (!("id" in track) || !track["id"]) {
              (track as ITrackModel).id = generateUUID();
            }
            return track;
          });
        }
        const currentSession = state.sessions.entities[state.currentSession];
        if (
          !("selectedRegionSet" in changes) &&
          changes["viewRegion"] &&
          currentSession &&
          changes["viewRegion"] === currentSession.viewRegion
        ) {
          changes["viewRegion"] = null;
        }
        browserSessionAdapter.updateOne(state.sessions, {
          id: state.currentSession,
          changes: {
            ...changes,

            updatedAt: Date.now(),
          },
        });
      }
    },
    rememberPangenome: (state, action: PayloadAction<{ key: string; view?: ComparisonView }>) => {
      const { key, view } = action.payload;
      const session = state.currentSession && state.sessions.entities[state.currentSession];
      // A graph worker can finish while its session is being replaced.
      if (!session || sessionKey(session) !== key || isEqual(session.pangenome, view)) return;
      if (view) session.pangenome = view;
      else delete session.pangenome;
      session.updatedAt = Date.now();
    },
    restoreLocalFiles: (
      state,
      action: PayloadAction<{ sessionKey: string; groups: FileGroup[] }>,
    ) => {
      const session = state.currentSession && state.sessions.entities[state.currentSession];
      if (!session || sessionKey(session) !== action.payload.sessionKey) return;
      const tracks = restoreTracks(session, action.payload.groups);
      if (tracks !== session.tracks) {
        browserSessionAdapter.updateOne(state.sessions, {
          id: session.id,
          changes: { tracks },
        });
      }
    },
    addTracks: (state, action: PayloadAction<ITrackModel | ITrackModel[]>) => {
      if (state.currentSession) {
        const session = state.sessions.entities[state.currentSession];
        if (session) {
          const newTracks = Array.isArray(action.payload)
            ? action.payload
            : [action.payload];

          const tracksWithIds = newTracks.map((track) => {
            if (!("id" in track) || !track["id"]) {
              return {
                ...(track as object),
                id: generateUUID(),
              } as ITrackModel;
            }
            return track;
          });

          browserSessionAdapter.updateOne(state.sessions, {
            id: state.currentSession,
            changes: {
              tracks: [...session.tracks, ...tracksWithIds],

              updatedAt: Date.now(),
            },
          });
        }
      }
    },
    recoverSession: (state, action: PayloadAction<{ original: BrowserSession; copy: BrowserSession }>) => {
      const { original, copy } = action.payload;
      browserSessionAdapter.setMany(state.sessions, [original, copy]);
      if (state.currentSession === original.id) state.currentSession = copy.id;
    },
    restoreSessions: (state, action: PayloadAction<BrowserSession[]>) => {
      browserSessionAdapter.addMany(state.sessions, action.payload);
    },
    upsertSession: (state, action: PayloadAction<BrowserSession>) => {
      browserSessionAdapter.upsertOne(state.sessions, action.payload);
    },
    deleteSession: (state, action: PayloadAction<uuid>) => {
      browserSessionAdapter.removeOne(state.sessions, action.payload);
    },
    // Delete an explicit set of sessions in one go, for the session list's
    // multi-select mode. The active session is skipped: deleting the session
    // being viewed would kick the user back to the genome picker mid-work.
    deleteSessions: (state, action: PayloadAction<uuid[]>) => {
      const ids = action.payload.filter((id) => id !== state.currentSession);
      browserSessionAdapter.removeMany(state.sessions, ids);
    },
    setCurrentSession: (state, action: PayloadAction<uuid | null>) => {
      state.currentSession = action.payload;
      if (action.payload) {
        const session = state.sessions.entities[action.payload];
        if (session) {
          browserSessionAdapter.updateOne(state.sessions, {
            id: action.payload,
            changes: { updatedAt: Date.now() },
          });
        }
      }
    },
    // Delete the `count` oldest sessions. `ids` is sorted by `createdAt`
    // ascending, so the oldest are at the front. The active session is never
    // pruned: this is the storage-quota recovery path, and dropping the session
    // the user is currently viewing would kick them back to the genome picker
    // in the middle of their work.
    pruneOldestSessions: (state, action: PayloadAction<number>) => {
      const count = Math.floor(action.payload);
      if (!Number.isFinite(count) || count <= 0) return;

      const prunable = (state.sessions.ids as uuid[]).filter(
        (id) => id !== state.currentSession,
      );
      browserSessionAdapter.removeMany(state.sessions, prunable.slice(0, count));
    },
    clearAllSessions: (state) => {
      browserSessionAdapter.removeAll(state.sessions);
      state.currentSession = null;
    },
  },
});

export const {
  createSession,
  upsertSession,
  recoverSession,
  restoreSessions,
  deleteSession,
  deleteSessions,
  setCurrentSession,
  updateCurrentSession,
  updateSession,
  addTracks,
  rememberPangenome,
  restoreLocalFiles,
  pruneOldestSessions,
  clearAllSessions,
} = browserSlice.actions;

export const selectSessionCount = (state: RootState) =>
  state.browser.present.sessions.ids.length;

export const selectCurrentSessionId = (state: RootState) => {
  return state.browser.present.currentSession;
};

const browserSessionSelectors = browserSessionAdapter.getSelectors(
  (state: RootState) => state.browser.present.sessions,
);

export { selectCurrentSession } from "../../sessionPosition";
export const selectSessions = browserSessionSelectors.selectAll;
export const selectSessionById = browserSessionSelectors.selectById;

export const selectCanUndo = (state: RootState) =>
  state.browser.past.length > 0;
export const selectCanRedo = (state: RootState) =>
  state.browser.future.length > 0;

export default browserSlice.reducer;
