import type { GenomeCoordinate } from "wuepgg3-track";
import { isLiveView } from "../../../backend/api/live/view.mjs";
import { collaborationRequest, LiveError, type Frame, type ViewerKey } from "./liveApi";
import { navigationInput, type LiveView } from "./liveView";
import type { BrowserSession } from "./redux/slices/browserSlice";

export type Member = { name: string; id: string; role: "pending" | "editor" };
export type Identity = { id: string; sub: string };
export type SharedState = Frame & (
  { role: "host"; participants: Member[] } | { role: "editor"; self: Member }
);
type Access = SharedState | { role: "pending"; self: Member } | { role: "viewer" };
export type SharedTrack = LiveView["tracks"][number];
export type Changes = Partial<{ label: string; height: number; color: string; flip: boolean; displayMode: string }>;
export type Edit =
  | { action: "settings"; id: number; changes: Changes }
  | { action: "add"; track: { type: string; name: string; url: string; indexUrl?: string } }
  | { action: "move"; id: number; before: number | null }
  | { action: "delete"; id: number }
  | { action: "navigate"; viewRegion: GenomeCoordinate };
export type Permission = { action: "approve"; id: string } | { action: "remove"; id: string };
type Command = Permission | (Edit & { version: number }) |
  { action: "status"; since?: number } | { action: "leave" } |
  { action: "request"; viewerToken: ViewerKey["viewerToken"]; name: string };

function member(value: Member) {
  return typeof value?.name === "string" && /^[a-f0-9]{8}$/.test(value.id) &&
    (value.role === "pending" || value.role === "editor");
}

export async function call(identity: Identity, command: Command, previous?: SharedState): Promise<Access> {
  const data = await collaborationRequest(identity.id, identity.sub, command);
  const invalid = new LiveError("Could not verify the collaboration response.");
  if (data?.role === "viewer" && command.action === "leave") return { role: "viewer" };
  if (data?.role === "pending" && member(data.self)) return { role: "pending", self: data.self };
  if (data?.role !== "host" && data?.role !== "editor") throw invalid;
  const { role, version, expiresAt, participants, self } = data;
  const view: LiveView = data.view ?? (command.action === "status" && version === previous?.version && previous?.view);
  if (!isLiveView(view) || view.tracks.some(t => !Number.isSafeInteger(t.id) || Number(t.id) <= 0)
      || new Set(view.tracks.map(t => t.id)).size !== view.tracks.length) throw invalid;
  if (role === "host" && Array.isArray(participants) && participants.every(member)) {
    return { role, version, expiresAt, view, participants };
  }
  if (role === "editor" && member(self)) return { role, version, expiresAt, view, self };
  throw invalid;
}

export function label(track: SharedTrack) {
  return track.options?.label || track.label || track.name || track.type || "Untitled";
}

function setting(track: SharedTrack, key: string) {
  if (key === "label") return label(track);
  if (key === "flip") return Boolean(track.flip);
  return track.options?.[key];
}

// Reapply an individual change only if its targets still exist and nobody
// changed the same field. Never submit an outdated copy of the whole view.
export function compatible(change: Edit, base: LiveView, latest: LiveView): boolean {
  if (change.action === "navigate" || change.action === "add") return true;
  const original = base.tracks.find(t => t.id === change.id);
  const current = latest.tracks.find(t => t.id === change.id);
  if (!original || !current) return false;
  if (change.action === "settings") {
    return Object.keys(change.changes).every(key => setting(original, key) === setting(current, key));
  }
  if (change.action === "move") {
    return base.tracks.map(t => t.id).join() === latest.tracks.map(t => t.id).join();
  }
  return JSON.stringify(original) === JSON.stringify(current);
}

export async function changeShared(identity: Identity, base: LiveView, change: Edit | Permission,
    current: SharedState): Promise<SharedState> {
  for (let attempt = 0; ; attempt++) {
    try {
      const permission = change.action === "approve" || change.action === "remove";
      if (!permission && !compatible(change, base, current.view)) {
        throw new LiveError("That track changed. Review the latest settings and try again.", 409);
      }
      const next = await call(identity, permission ? change : { ...change, version: current.version });
      if (next.role !== current.role) throw new LiveError("Editing access changed.", 403);
      return next;
    } catch (e) {
      // A definitive 409 never committed. Network timeouts are ambiguous,
      // especially for additions, and must not trigger a duplicate operation.
      if (attempt || !(e instanceof LiveError) || e.status !== 409 || !e.version) throw e;
      const latest = await call(identity, { action: "status" });
      if (latest.role !== current.role) throw new LiveError("Editing access changed.", 403);
      current = latest;
    }
  }
}

export function workspaceView(view: LiveView, title = "Shared view"): BrowserSession {
  const region = navigationInput(view.viewRegion);
  return {
    id: "collaboration", title, bundleId: null, genomeId: view.genomeId,
    viewRegion: region, userViewRegion: region, overrideViewRegion: null,
    tracks: view.tracks.map(track => ({ ...track, metadata: {}, isSelected: false })),
    highlights: view.highlights.map(h => ({ ...h, tag: "" })),
    metadataTerms: [], regionSets: [], selectedRegionSet: null,
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}
