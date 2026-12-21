import type { RootState } from "./redux/createStore";
import type { BrowserSession } from "./redux/slices/browserSlice";

// A catalog edit can change where new sessions start. A restored view must
// keep its own position, including when it was saved before the first pan.
export function sessionPosition(session: Pick<BrowserSession,
  "userViewRegion" | "overrideViewRegion" | "viewRegion"
>) {
  return session.userViewRegion || session.overrideViewRegion || session.viewRegion;
}

// Some older local sessions stored a coordinate object instead of a string.
export function sessionRegionLabel(region: string | { coordinate?: string } | null) {
  return (typeof region === "string" ? region : region?.coordinate) || "—";
}

// The public hook also runs in server-side module graphs. Keep the selector
// independent of browser-only track imports and the Redux slice initializer.
export function selectCurrentSession(state: RootState) {
  const { currentSession, sessions } = state.browser.present;
  return currentSession ? sessions.entities[currentSession] : null;
}
