import { afterEach, expect, it, vi } from "vitest";
import type { AppDispatch, RootState } from "./redux/createStore";
import { loadSiteConfig } from "./siteConfig";
import { openOnlineSession } from "./openOnlineSession";
import { savedView } from "./onlineSessions";

const { localGenome, convert } = vi.hoisted(() => ({
  localGenome: vi.fn(),
  convert: vi.fn((view) => ({
    ...view,
    id: "new-local-id",
    tracks: view.tracks.map(() => ({ genome: view.genomeId })),
  })),
}));
vi.mock("wuepgg3-track", () => ({
  getGenomeConfig: (name: string) => (name === "hg38" ? { genome: {} } : null),
  GenomeHubManager: { getInstance: () => ({ getGenomeById: localGenome }) },
}));
vi.mock("./redux/thunk/session", () => ({ convertSession: convert }));
vi.mock("./redux/slices/browserSlice", () => ({
  selectCurrentSessionId: (state: RootState) =>
    state.browser.present.currentSession,
  upsertSession: (payload: unknown) => ({ type: "upsert", payload }),
  setCurrentSession: (payload: string) => ({ type: "select", payload }),
}));
vi.mock("./redux/slices/utilitySlice", () => ({ showNotice: vi.fn() }));

const key = {
  apiUrl: "https://api.example.org",
  id: "a".repeat(32),
  readToken: "R".repeat(43),
};
const chromosomes = [{ name: "chr1", length: 700 }];
const customView = {
  genomeId: "custom",
  chromosomes,
  customGenome: true,
  viewRegion: "chr1:1-100",
  userViewRegion: "chr1:50-200",
  tracks: [{ type: "ruler" }, { type: "bigwig", genome: "mm10" }],
};
const dispatch = vi.fn();
async function open(view: unknown, switched = false) {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ apiUrl: key.apiUrl, features: { remoteSessions: true } }),
    )
    .mockResolvedValueOnce(
      Response.json({
        session: view,
        version: 1,
        expiresAt: 2000000000,
        access: "viewer",
      }),
    );
  vi.stubGlobal("fetch", fetch);
  await loadSiteConfig();
  let currentSession = "initial";
  const promise = openOnlineSession(
    dispatch as unknown as AppDispatch,
    () => ({ browser: { present: { currentSession } } }) as RootState,
    key,
  );
  if (switched) currentSession = "next";
  return promise;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("never passes remote chromosomes to the import path or puts access keys into Redux", async () => {
  localGenome.mockResolvedValueOnce({ chromosomes });
  await open(customView);
  expect(convert.mock.calls[0][0].chromosomes).toBeUndefined();
  const inserted = dispatch.mock.calls[0][0].payload;
  expect(inserted.chromosomes).toBe(chromosomes);
  expect(inserted.viewRegion).toBe(customView.userViewRegion);
  expect(inserted.tracks[1].genome).toBe("mm10");
  expect(JSON.stringify(dispatch.mock.calls)).not.toContain(key.readToken);
  expect(savedView(inserted.id)?.readToken).toBe(key.readToken);
});

it("leaves local genomes and sessions alone for missing or mismatched assemblies", async () => {
  localGenome.mockRejectedValueOnce(new Error("missing"));
  await expect(open(customView)).rejects.toThrow(/genome/);
  localGenome.mockResolvedValueOnce({
    chromosomes: [{ name: "chr1", length: 8 }],
  });
  await expect(open(customView)).rejects.toThrow(/genome/);
  expect(convert).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

it("ignores responses that arrive after a session switch", async () => {
  await open({ ...customView, genomeId: "hg38", customGenome: false }, true);
  expect(convert).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});
