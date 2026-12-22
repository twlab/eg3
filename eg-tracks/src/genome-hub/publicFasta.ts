export type PublicFasta = { url: string; fai?: string; gzi?: string };

function address(value: unknown, label: string): string {
  const invalid = () => new Error(
    "Use a public HTTPS or s3:// file address for the " + label +
    " without credentials, spaces, a query string or a fragment.",
  );
  if (typeof value !== "string" || !/^(?:https|s3):\/\/[^/@]+\/./i.test(value) ||
      /[\\\s?#\p{Cc}]/u.test(value)) throw invalid();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid(); // URL parser messages can contain credentials.
  }
  const host = url.hostname;
  if (!host || url.username || url.password || url.pathname.endsWith("/") ||
      /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa)$/i.test(host)) throw invalid();
  if (url.protocol === "s3:") {
    // Use the same bucket syntax as the browser's S3 → HTTPS reader.
    if (url.port || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(host) ||
        host.includes("..") || /^\d+(?:\.\d+){3}$/.test(host)) throw invalid();
  } else {
    // Saved links need a DNS name. This also excludes literal IP addresses,
    // including the alternate IPv4 spellings normalized by the URL parser.
    if (!host.includes(".") || /^\d+(?:\.\d+){3}$/.test(host) ||
        !host.split(".").every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) throw invalid();
  }
  return value;
}

/** Only these three public file locations can travel with a custom assembly. */
export function parsePublicFasta(input: unknown): PublicFasta {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Expected a public FASTA reference with a file URL.");
  }
  const keys = Object.keys(input);
  if (!keys.includes("url") || keys.some(key => !["url", "fai", "gzi"].includes(key))) {
    throw new Error("A public FASTA reference requires url and accepts only fai and gzi as optional fields.");
  }
  const data = input as Partial<PublicFasta>;
  const result: PublicFasta = { url: address(data.url, "FASTA") };
  if (keys.includes("fai") && data.fai !== undefined) result.fai = address(data.fai, ".fai index");
  if (keys.includes("gzi") && data.gzi !== undefined) result.gzi = address(data.gzi, ".gzi index");
  return result;
}

// Older installed assemblies could contain arbitrary unrecognized JSON fields.
// Never treat a malformed or signed address as a reusable public reference.
export function savedPublicFasta(input: unknown): PublicFasta | undefined {
  if (!input) return;
  try {
    return parsePublicFasta(input);
  } catch {
    return;
  }
}
