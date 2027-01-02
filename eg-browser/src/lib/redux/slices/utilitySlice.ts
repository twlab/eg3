import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { ToolState, TOGGLE_TOOLS, ACTION_TOOLS } from "wuepgg3-track";
import { RootState } from "../createStore";

interface UtilityState {
  toolState: ToolState;
  shortLink: string;
  fullUrlForShortLink: string;
  // A failed save stays visible across session changes until a write succeeds.
  storageFull: boolean;
  storageNearlyFull: boolean;
  /**
   * The user dismissed that warning. Kept so the same warning is not raised
   * again on every check; it re-arms once there is comfortable room again.
   */
  storageWarningAcknowledged: boolean;
  /**
   * A message for the user that does not block the page, e.g. why a link
   * could not be loaded as written. Shown by NoticeBanner until dismissed.
   */
  notice: Notice | null;
}

export interface Notice {
  level: "info" | "error";
  message: string;
  recoveryKey?: string;
}

const initialToolState: ToolState = {
  tool: "Drag",
  actionTool: null,
  actionCount: 0,
};

const initialState: UtilityState = {
  toolState: initialToolState,
  shortLink: "",
  fullUrlForShortLink: "",
  storageFull: false,
  storageNearlyFull: false,
  storageWarningAcknowledged: false,
  notice: null,
};

export const utilitySlice = createSlice({
  name: "utility",
  initialState,
  reducers: {

    /**
     * Set the active toggle tool.
     * If the same tool is already active, it is deselected (set to null).
     * Selecting a new toggle tool replaces any previously active toggle tool.
     */
    setToggleTool: (state, action: PayloadAction<string | null>) => {
      const next = action.payload;
      if (next === null || state.toolState.tool === next) {
        state.toolState.tool = null;
      } else if (TOGGLE_TOOLS.has(next)) {
        state.toolState.tool = next;
      }
    },
    /**
     * Dispatch an action tool (pan/zoom). Increments actionCount so the same
     * action can be triggered multiple times in a row.
     */
    dispatchAction: (state, action: PayloadAction<string>) => {
      if (ACTION_TOOLS.has(action.payload)) {
        state.toolState.actionTool = action.payload;
        state.toolState.actionCount += 1;
      }
    },
    /**
     * Unselect all toggle tools. Drag is unaffected.
     * Called on Escape keypress.
     */
    escapeTools: (state) => {
      state.toolState.tool = null;
    },
    setShortLink: (
      state,
      action: PayloadAction<{ shortLink: string; fullUrl: string }>,
    ) => {
      state.shortLink = action.payload.shortLink;
      state.fullUrlForShortLink = action.payload.fullUrl;
    },
    clearShortLink: (state) => {
      state.shortLink = "";
      state.fullUrlForShortLink = "";
    },
    reportStorageFull: (state) => {
      state.storageFull = true;
      state.storageNearlyFull = false;
    },
    /**
     * Record the result of a headroom probe: true when there is still room to
     * spare, false when storage has crossed the warning mark.
     */
    setStorageHeadroom: (state, action: PayloadAction<boolean>) => {
      if (action.payload) {
        state.storageNearlyFull = false;
        // Comfortable again, so a future squeeze is worth mentioning.
        state.storageWarningAcknowledged = false;
        return;
      }
      if (!state.storageWarningAcknowledged) state.storageNearlyFull = true;
    },
    showNotice: (state, action: PayloadAction<Notice>) => {
      state.notice = action.payload;
    },
    dismissNotice: (state) => {
      state.notice = null;
    },
    dismissStorageNearlyFull: (state) => {
      state.storageNearlyFull = false;
      state.storageWarningAcknowledged = true;
    },
    clearStorageFull: (state) => {
      state.storageFull = false;
    },
    // Changing sessions cannot change this site's available storage.
    resetUtility: (state) => ({
      ...initialState,
      storageFull: state.storageFull,
      storageNearlyFull: state.storageNearlyFull,
      storageWarningAcknowledged: state.storageWarningAcknowledged,
      // raised while a link is loading, i.e. right before the session changes
      notice: state.notice,
    }),
  },
});

export const {
  setToggleTool,
  dispatchAction,
  escapeTools,
  setShortLink,
  clearShortLink,
  reportStorageFull,
  setStorageHeadroom,
  dismissStorageNearlyFull,
  showNotice,
  dismissNotice,
  clearStorageFull,
  resetUtility,
} = utilitySlice.actions;

export const selectToolState = (state: RootState) => state.utility.toolState;
export const selectShortLink = (state: RootState) => state.utility.shortLink;
export const selectFullUrlForShortLink = (state: RootState) =>
  state.utility.fullUrlForShortLink;
export const selectStorageFull = (state: RootState) => state.utility.storageFull;
export const selectStorageNearlyFull = (state: RootState) =>
  state.utility.storageNearlyFull;
export const selectNotice = (state: RootState) => state.utility.notice;

export default utilitySlice.reducer;
