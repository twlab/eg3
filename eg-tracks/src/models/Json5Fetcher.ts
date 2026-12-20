import JSON5 from "json5";

export default class Json5Fetcher {
  async get(url: string, signal?: AbortSignal): Promise<any> {
    // WashU hubs can contain JSON5 comments and trailing commas.
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error("Hub request failed (HTTP " + response.status + ")");
    return JSON5.parse(await response.text());
  }
}
