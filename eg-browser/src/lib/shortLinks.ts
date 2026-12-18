import { siteConfig } from "./siteConfig";

export async function createShortLink(fullUrl: string) {
  if (!siteConfig.tinyUrl || !siteConfig.apiUrl) {
    throw new Error("Link shortening is disabled");
  }
  const response = await fetch(`${siteConfig.apiUrl}/short-links`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: fullUrl }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Shortening failed");

  const { shortUrl } = await response.json();
  const url = new URL(shortUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !["tiny.one", "tinyurl.com"].includes(url.host) ||
    url.search ||
    url.hash ||
    !/^\/[A-Za-z0-9_-]{1,255}$/.test(url.pathname)
  ) {
    throw new Error("Invalid TinyURL");
  }
  return url.href;
}
