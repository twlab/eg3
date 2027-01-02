import { expect, it } from "vitest";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { formatBytes, measureSessions, storageRows, storageTotals } from "./sessionStorageUsage";

const sessions = [
  { id: "a", createdAt: 1, updatedAt: 5, genomeId: "hg38", title: "α".repeat(128) },
  { id: "b", createdAt: 2, updatedAt: 4, genomeId: "hg38", title: "b" },
  { id: "c", createdAt: 3, updatedAt: 3, genomeId: "hg38", title: "c" },
] as BrowserSession[];

it("orders record estimates independently from file bytes, breaking ties by last edit", () => {
  const records = measureSessions(sessions);
  const files = new Map([[records[1].key, { bytes: 2048, copies: 1, links: 2 }]]);
  const ids = (rows: ReturnType<typeof measureSessions>) => rows.map(row => row.session.id);
  expect(ids(storageRows(records, files, "records"))).toEqual(["a", "c", "b"]);
  expect(ids(storageRows(records, files, "copies"))).toEqual(["b", "a", "c"]);
  expect(ids(storageRows(records, files, "oldest"))).toEqual(["c", "b", "a"]);
  expect(ids(records)).toEqual(["a", "b", "c"]);
  expect(storageRows(records, undefined, "records")[0].files).toBeUndefined();
  const totals = storageTotals(storageRows(records, files, "records").slice(1));
  expect(totals).toEqual({ records: sessions.slice(1).reduce((n, x) => n + JSON.stringify(x).length * 2, 0),
    copies: 2048, links: 2 });
});

it("formats sizes using binary units, including tiny indexes and multi-session totals", () => {
  expect([0, 13, 1024, 1536, 256 * 1024 ** 2, 2 * 1024 ** 3].map(formatBytes))
    .toEqual(["0 B", "13 B", "1.0 KiB", "1.5 KiB", "256 MiB", "2.0 GiB"]);
});
