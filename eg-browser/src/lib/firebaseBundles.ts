// Loaded only for sites that explicitly opt into the legacy bundle store.
import { initializeApp } from "firebase/app";
import { get, getDatabase, ref, remove, set } from "firebase/database";

const app = initializeApp(
  {
    apiKey: import.meta.env.VITE_FIREBASE_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_DOMAIN,
    databaseURL: import.meta.env.VITE_FIREBASE_DATABASE,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  },
  "eg3-bundles",
);
const db = getDatabase(app);

export async function readBundle(id: string) {
  const snapshot = await get(ref(db, `sessions/${id}`));
  return snapshot.val();
}

export function writeBundle(id: string, bundle: object) {
  return set(ref(db, `sessions/${id}`), JSON.parse(JSON.stringify(bundle)));
}

export function deleteSession(bundleId: string, sessionId: string) {
  return remove(ref(db, `sessions/${bundleId}/sessionsInBundle/${sessionId}`));
}
