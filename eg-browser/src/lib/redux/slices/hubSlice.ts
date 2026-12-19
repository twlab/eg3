import type { ConnectedHub } from "../../ucscConnection";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { RootState } from "../createStore";
import { ITrackModel } from "wuepgg3-track";

export const hubSlice = createSlice({
  name: "hub",
  initialState: {
    ucscHubs: [] as ConnectedHub[],
    publicTracksPool: [] as ITrackModel[],
    customTracksPool: [] as ITrackModel[],
    savedDeleteTrackList: [] as ITrackModel[],
    screenshotData: {} as { [key: string]: any },
    screenShotOpen: false as boolean,
    loadedPublicHub: {} as { [key: string]: boolean },
    bundle: {
      bundleId: null,
      currentId: null,
      sessionsInBundle: null,
    } as {
      bundleId: string | null;
      currentId: string | null;
      sessionsInBundle: { [key: string]: any } | null;
    },
  },
  reducers: {
    connectUcscHub: (state, { payload }: PayloadAction<ConnectedHub>) => {
      const index = state.ucscHubs.findIndex(hub => hub.id === payload.id);
      if (index < 0) state.ucscHubs.push(payload);
      else state.ucscHubs[index] = payload;
    },
    disconnectUcscHub: (state, { payload }: PayloadAction<string>) => {
      state.ucscHubs = state.ucscHubs.filter(hub => hub.id !== payload);
    },
    addPublicTracksPool: (state, action: PayloadAction<ITrackModel[]>) => {
      state.publicTracksPool = action.payload;
    },
    addCustomTracksPool: (state, action: PayloadAction<ITrackModel[]>) => {
      state.customTracksPool = action.payload;
    },
    updateScreenShotData: (
      state,
      action: PayloadAction<{ [key: string]: any }>
    ) => {
      state.screenshotData = action.payload;
    },

    updateBundle: (
      state,
      action: PayloadAction<{
        bundleId: string | null;
        currentId: string | null;
        sessionsInBundle: { [key: string]: any } | null;
      }>
    ) => {
      state.bundle = action.payload;
    },
    removeSessionFromBundle: (
      state,
      { payload }: PayloadAction<{ bundleId: string; sessionId: string }>,
    ) => {
      // A delete can finish after the user switches bundles.
      const { bundle } = state;
      if (bundle.bundleId !== payload.bundleId || !bundle.sessionsInBundle) return;
      delete bundle.sessionsInBundle[payload.sessionId];
      if (bundle.currentId === payload.sessionId) bundle.currentId = null;
    },
    updateScreenShotOpen: (state, action: PayloadAction<boolean>) => {
      state.screenShotOpen = action.payload;
    },
    updateLoadedPublicHub: (
      state,
      action: PayloadAction<{ [key: string]: boolean }>
    ) => {
      state.loadedPublicHub = action.payload;
    },
    updateSavedDeleteTrackList: (
      state,
      action: PayloadAction<ITrackModel[]>
    ) => {
      state.savedDeleteTrackList = action.payload;
    },
    resetState: (state) => {
      state.ucscHubs = [];
      state.publicTracksPool = [];
      state.customTracksPool = [];
      state.savedDeleteTrackList = [];
      state.screenshotData = {};
      state.screenShotOpen = false;
      state.loadedPublicHub = {};
      state.bundle = {
        bundleId: null,
        currentId: null,
        sessionsInBundle: null,
      };
    },
  },
});
export const {
  connectUcscHub,
  disconnectUcscHub,
  addPublicTracksPool,
  addCustomTracksPool,
  updateScreenShotData,
  updateScreenShotOpen,
  resetState,
  updateLoadedPublicHub,
  updateBundle,
  removeSessionFromBundle,
  updateSavedDeleteTrackList,
} = hubSlice.actions;

export const selectUcscHubs = (state: RootState) => state.hub.ucscHubs;
export const selectPublicTracksPool = (state: RootState) =>
  state.hub.publicTracksPool;
export const selectCustomTracksPool = (state: RootState) =>
  state.hub.customTracksPool;
export const selectScreenShotData = (state: RootState) =>
  state.hub.screenshotData;
export const selectScreenShotOpen = (state: RootState) =>
  state.hub.screenShotOpen;
export const selectLoadedPublicHub = (
  state: RootState
): { [key: string]: boolean } => state.hub.loadedPublicHub;
export const selectBundle = (state: RootState) => state.hub.bundle;
export const selectSavedDeleteTrackList = (state: RootState) =>
  state.hub.savedDeleteTrackList;

export default hubSlice.reducer;
