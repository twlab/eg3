import type { BrowserSession } from "./redux/slices/browserSlice";
import { shareableView } from "./shareableView";

// Keep the existing ?blob format. Avoid the function argument limit on large views.
function encodeView(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary)
    .replace(/\+/g, ".")
    .replace(/\//g, "_")
    .replace(/=/g, "-");
}

export function viewLink(view: ReturnType<typeof shareableView> | null) {
  const url = new URL(window.location.origin + window.location.pathname);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  url.searchParams.set("blob", encodeView(JSON.stringify(view)));
  return url.href;
}

export function browserViewLink(session: BrowserSession) {
  return viewLink(shareableView(session));
}
