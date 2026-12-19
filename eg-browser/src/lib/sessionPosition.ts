import type { BrowserSession } from "./redux/slices/browserSlice";

// A catalog edit can change where new sessions start. A restored view must
// keep its own position, including when it was saved before the first pan.
export function sessionPosition(session: Pick<BrowserSession,
  "userViewRegion" | "overrideViewRegion" | "viewRegion"
>) {
  return session.userViewRegion || session.overrideViewRegion || session.viewRegion;
}
