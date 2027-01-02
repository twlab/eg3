import type { BrowserSession } from "./redux/slices/browserSlice";
import type { readRememberedUsage } from "./rememberedFiles/storage";
import { sessionKey } from "./rememberedFiles/tracks";
import { getSerializedSize } from "./utils/storageManager";

export type FileUsage = Awaited<ReturnType<typeof readRememberedUsage>>;
export type StorageOrder = "records" | "copies" | "oldest";

export function formatBytes(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1;
  const value = bytes / 1024 ** unit;
  return value.toFixed(value < 100 ? 1 : 0) + [" B", " KiB", " MiB", " GiB"][unit];
}

// Estimate the current view, including edits that could not be persisted.
// Browser quotas, preferences and per-key overhead are deliberately excluded.
export function measureSessions(sessions: BrowserSession[]) {
  return sessions.map(session => ({
    session, key: sessionKey(session), bytes: getSerializedSize(session) * 2,
  }));
}

export function storageRows(records: ReturnType<typeof measureSessions>, files: FileUsage | undefined, order: StorageOrder) {
  return records.map(row => ({ ...row, files: files?.get(row.key) })).sort((a, b) => {
    if (order === "copies") {
      const difference = (b.files?.bytes ?? 0) - (a.files?.bytes ?? 0);
      if (difference) return difference;
    }
    if (order !== "oldest" && a.bytes !== b.bytes) return b.bytes - a.bytes;
    return a.session.updatedAt - b.session.updatedAt;
  });
}

export function storageTotals(rows: ReturnType<typeof storageRows>) {
  let records = 0, copies = 0, links = 0;
  for (const row of rows) {
    records += row.bytes;
    copies += row.files?.bytes ?? 0;
    links += row.files?.links ?? 0;
  }
  return { records, copies, links };
}
