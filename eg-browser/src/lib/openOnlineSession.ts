import { loadAccountSession, rememberAccountView } from "./accountSessions";
import { getGenomeConfig, GenomeHubManager } from "wuepgg3-track";
import type { AppDispatch, RootState } from "./redux/createStore";
import {
  type BrowserSession,
  selectCurrentSessionId,
  setCurrentSession,
  upsertSession,
} from "./redux/slices/browserSlice";
import { showNotice } from "./redux/slices/utilitySlice";
import { convertSession } from "./redux/thunk/session";
import { readOnline, rememberView, SessionError } from "./onlineSessions";

let lastOpen = 0;

// A slow lookup must not take a user back from a newer link or local session.
export function beginSessionOpen(getState: () => RootState) {
  const request = ++lastOpen;
  const initialId = selectCurrentSessionId(getState());
  return () => request === lastOpen && initialId === selectCurrentSessionId(getState());
}

export async function localCopy(dispatch: AppDispatch, view: BrowserSession & {
  regionSetView?: BrowserSession["selectedRegionSet"];
}): Promise<BrowserSession> {
  try {
    // Unlike an explicit JSON import, following a link must never install
    // a custom genome or overwrite one stored in the viewer's IndexedDB.
    const builtIn = getGenomeConfig(view.genomeId)?.genome;
    const custom = builtIn
      ? null
      : await GenomeHubManager.getInstance().getGenomeById(view.genomeId);
    if (view.customGenome && !custom) throw new Error();
    const chromosomes = view.chromosomes;
    if (
      custom &&
      chromosomes &&
      (chromosomes.length !== custom.chromosomes.length ||
        custom.chromosomes.some(
          ({ name, length }, i) =>
            name !== chromosomes[i]?.name ||
            length !== chromosomes[i]?.length,
        ))
    )
      throw new Error();
    const session: BrowserSession = convertSession(
      {
        ...view,
        chromosomes: undefined,
        customGenome: Boolean(custom),
        viewRegion: view.userViewRegion || view.viewRegion,
        regionSetView: view.selectedRegionSet ?? view.regionSetView,
      },
      dispatch,
    );
    if (!session.genomeId || !session.viewRegion) throw new Error();
    session.chromosomes = custom?.chromosomes ?? null;
    // Preserve secondary genomes in comparisons. convertSession assigns fresh
    // local IDs and defaults every track to the primary genome.
    session.tracks.forEach((track, index) => {
      if (view.tracks[index].genome) track.genome = view.tracks[index].genome;
    });
    return session;
  } catch {
    throw new SessionError(
      "Could not open this view. Check that its genome is installed.",
    );
  }
}

export async function openOnlineSession(
  dispatch: AppDispatch,
  getState: () => RootState,
  key:
    | Parameters<typeof readOnline>[0]
    | Parameters<typeof loadAccountSession>[0],
) {
  const active = beginSessionOpen(getState);
  const { session: view, saved } =
    "editToken" in key ? await readOnline(key) : await loadAccountSession(key);
  if (!active()) return;
  const session = await localCopy(dispatch, view);
  if (!active()) return;
  if ("editToken" in saved) rememberView(session.id, saved);
  else rememberAccountView(session.id, saved);
  dispatch(upsertSession(session));
  dispatch(setCurrentSession(session.id));
  dispatch(
    showNotice({
      level: "info",
      message:
        "editToken" in saved
          ? "Anyone with this link can edit the session. Changes stay local until you choose Update online in Sessions."
          : "owner" in saved
            ? "Opened your online session. Changes stay local until you save."
            : saved.access === "edit"
              ? "You can update the shared session from Sessions."
              : "You have a view-only link. Your changes stay in your local copy.",
    }),
  );
}
